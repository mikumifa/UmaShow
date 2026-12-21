// Display-only integration for the CN client. Localify config and behaviour
// adapted from umamusume-localify-android-zh (see assets/Localify-LICENSE.txt).
#include "display.h"
#include "json.hpp"
#include <algorithm>
#include <atomic>
#include <android/log.h>
#include <cmath>
#include <codecvt>
#include <dlfcn.h>
#include <filesystem>
#include <fstream>
#include <locale>
#include <mutex>
#include <unordered_map>
#include <unordered_set>

namespace {
using Json = nlohmann::json;
using namespace std;
using Obj = void *;
using Method = void **;
struct Class {
    const char *assembly, *ns, *name;
};
Class game(const char *name) { return {"umamusume.dll", "Gallop", name}; }
Class unity(const char *name) { return {"UnityEngine.CoreModule.dll", "UnityEngine", name}; }
const Class scaler{"UnityEngine.UI.dll", "UnityEngine.UI", "CanvasScaler"};
const Class bundle{"UnityEngine.AssetBundleModule.dll", "UnityEngine", "AssetBundle"};
const Class spring{"umamusume.dll", "Gallop.Model.Component", "CySpringUpdater"};
const Class text{"UnityEngine.UI.dll", "UnityEngine.UI", "Text"};
const Class tmp{"Unity.TextMeshPro.dll", "TMPro", "TMP_Text"};
const Class audio{"Cute.Cri.Assembly.dll", "Cute.Cri", "AtomSourceEx"};
const Class query{"LibNative.Runtime.dll", "LibNative.Sqlite3", "Query"};

void *lib, *domain;
Hook install;
Caption caption;
string failed;
Json settings;
void warn(const string &label) {
    if (failed.find(label) == string::npos)
        failed += (failed.empty() ? "" : "、") + label;
}
template <class F> F symbol(const char *name) { return reinterpret_cast<F>(dlsym(lib, name)); }
Obj klass(Class c) {
    static auto open = symbol<Obj (*)(Obj, const char *)>("il2cpp_domain_assembly_open");
    static auto image = symbol<Obj (*)(Obj)>("il2cpp_assembly_get_image");
    static auto find = symbol<Obj (*)(Obj, const char *, const char *)>("il2cpp_class_from_name");
    auto assembly = open(domain, c.assembly);
    auto img = assembly ? image(assembly) : nullptr;
    return img ? find(img, c.ns, c.name) : nullptr;
}
Method lookup(Class c, const char *name, int count, bool isStatic = false, int firstType = 0) {
    static auto methods = symbol<Method (*)(Obj, void **)>("il2cpp_class_get_methods");
    static auto methodName = symbol<const char *(*)(Method)>("il2cpp_method_get_name");
    static auto argc = symbol<uint32_t (*)(Method)>("il2cpp_method_get_param_count");
    static auto flags = symbol<uint32_t (*)(Method, uint32_t *)>("il2cpp_method_get_flags");
    static auto param = symbol<Obj (*)(Method, uint32_t)>("il2cpp_method_get_param");
    static auto type = symbol<int (*)(Obj)>("il2cpp_type_get_type");
    Obj cl = klass(c);
    if (!cl || !methods || !methodName || !argc || !flags || !param || !type)
        return nullptr;
    void *it = nullptr;
    while (auto m = methods(cl, &it)) {
        uint32_t impl = 0;
        if (*m && argc(m) == count && strcmp(methodName(m), name) == 0 &&
            bool(flags(m, &impl) & 0x10) == isStatic && (!firstType || type(param(m, 0)) == firstType)) {
            // Screen also has a three-parameter overload taking FullScreenMode.
            if (count == 3 && !strcmp(name, "SetResolution") && type(param(m, 2)) != 2)
                continue;
            return m;
        }
    }
    return nullptr;
}
template <class F> bool replace(Method m, F fn, F &original, const char *label) {
    if (m && install(*m, reinterpret_cast<void *>(fn), reinterpret_cast<void **>(&original)) == 0)
        return true;
    warn(label);
    return false;
}
// Calls which may throw managed exceptions use the public runtime invocation API.
Obj invoke(Method m, Obj receiver = nullptr, void **args = nullptr) {
    static auto run = symbol<Obj (*)(Method, Obj, void **, Obj *)>("il2cpp_runtime_invoke");
    if (!m || !run)
        return nullptr;
    Obj exception = nullptr;
    auto value = run(m, receiver, args, &exception);
    return exception ? nullptr : value;
}
Obj objectType(Class c) {
    static auto get = symbol<Obj (*)(Obj)>("il2cpp_class_get_type");
    static auto reflect = symbol<Obj (*)(Obj)>("il2cpp_type_get_object");
    auto cl = klass(c);
    return cl && get && reflect ? reflect(get(cl)) : nullptr;
}
Obj str(const string &value) {
    static auto create = symbol<Obj (*)(const char *)>("il2cpp_string_new");
    return create ? create(value.c_str()) : nullptr;
}
u16string characters(Obj s) {
    static auto length = symbol<int (*)(Obj)>("il2cpp_string_length");
    static auto chars = symbol<const char16_t *(*)(Obj)>("il2cpp_string_chars");
    if (!s || !length || !chars)
        return {};
    int n = length(s);
    return n > 0 && n < 65536 ? u16string(chars(s), n) : u16string{};
}
string utf8(const u16string &s) {
    try {
        return wstring_convert<codecvt_utf8_utf16<char16_t>, char16_t>().to_bytes(s);
    } catch (...) {
        return {};
    }
}
int value(const char *key, int fallback = -1) { return settings.value(key, fallback); }
bool enabled(const char *key, bool fallback = false) { return settings.value(key, fallback); }
string path(const char *key) { return settings.value(key, string{}); }

// Only immutable preferences and an atomic window snapshot are read by Unity.
struct Size {
    int x, y;
};
struct Scale {
    float x, y;
};
atomic<uint32_t> windowSize{0};
Size viewport(uint32_t v) { return {int((v >> 16) & 0x3fff), int(v & 0xffff)}; }
bool adaptive, landscape, systemResolution, guide;
atomic<bool> hideLoading{false};
float uiScale, animationScale, renderScale;
int fps, aa, mode, quality;
bool split(uint32_t v) { return adaptive && (v >> 31); }
// Unity can set its initial orientation before the activity has a measured window.
// Wait for that first measurement before applying a fullscreen-only override.
bool forceWide(uint32_t v) { return landscape && (!adaptive || (v && !split(v))); }
// A 50/50 or 2/3 tablet split is nearly square. Rotating the virtual display
// as the divider crosses 1:1 changes the compatibility scale under the window.
// Keep the phone layout until there is space for a landscape tablet layout.
bool wide(uint32_t v) {
    auto size = viewport(v);
    return split(v) ? size.x * 3 >= size.y * 4 : forceWide(v);
}
bool (*verticalOriginal)(Method);
bool isVertical(Method m) {
    auto v = windowSize.load();
    return split(v) ? !wide(v) : verticalOriginal(m);
}
Method resolution, frameRate, antiAlias, orientation;
Method reference, setScale, screenWidth, screenHeight;
Method findActive, updateOriginalSize, adjustSafeArea, resizeUiTexture, updateSceneTexture;
Method uiTexture, textureWidth, textureHeight, cameraSize;
Method canvasList, defaultResolution, setReference, arrayAt, setupSafeArea, forceCanvasUpdate;
Method getBackground, resizeBackground;
struct Rect {
    float x, y, w, h;
};
bool expanded(uint32_t v) { return split(v) && (v & 0x40000000U); }
Size bufferSize() {
    if (!screenWidth || !screenHeight)
        return viewport(windowSize.load());
    return {reinterpret_cast<int (*)(Method)>(*screenWidth)(screenWidth),
            reinterpret_cast<int (*)(Method)>(*screenHeight)(screenHeight)};
}
// Android's compatibility window still reports the old visible frame as
// the safe area. This is a stale inset, not a cutout in the resized pane.
Rect (*unityAreaOriginal)(Method);
Rect unityArea(Method m) {
    auto area = unityAreaOriginal(m);
    if (!expanded(windowSize.load()))
        return area;
    auto size = bufferSize();
    if (size.x > 0 && size.y > 0 &&
        (area.h < .9f * size.y || area.w < .9f * size.x || area.h > size.y + 1 || area.w > size.x + 1))
        return {0, 0, float(size.x), float(size.y)};
    return area;
}
Scale (*sourceOriginal)(Obj, Method);
Rect (*areaOriginal)(Obj, bool, Method);
Scale areaSource(Obj self, Method m) {
    if (!expanded(windowSize.load()))
        return sourceOriginal(self, m);
    auto size = bufferSize();
    return {float(size.x), float(size.y)};
}
Rect gameArea(Obj self, bool over, Method m) {
    auto original = areaOriginal(self, over, m);
    auto window = windowSize.load();
    if (!expanded(window))
        return original;
    auto size = bufferSize();
    if (size.x < 1 || size.y < 1)
        return original;
    static uint32_t reported;
    if (reported != window) {
        reported = window;
        __android_log_print(ANDROID_LOG_INFO, "UmaShow", "UI area %.0f,%.0f %.0fx%.0f buffer=%dx%d",
                            original.x, original.y, original.w, original.h, size.x, size.y);
    }
    return {0, 0, float(size.x), float(size.y)};
}
Obj activeComponent(Class type) {
    auto component = objectType(type);
    void *args[] = {component};
    return component ? invoke(findActive, nullptr, args) : nullptr;
}
Size uiSize(Obj ui) {
    auto texture = invoke(uiTexture, ui);
    if (!texture || !textureWidth || !textureHeight)
        return {};
    using Dimension = int (*)(Obj, Method);
    return {reinterpret_cast<Dimension>(*textureWidth)(texture, textureWidth),
            reinterpret_cast<Dimension>(*textureHeight)(texture, textureHeight)};
}
// Mirror WaitResizeUI's reference resolution update for all of the game's
// UI canvases, including the header, footer and dialogs that survive a drag.
void alignCanvases(Obj ui) {
    static auto length = symbol<uintptr_t (*)(Obj)>("il2cpp_array_length");
    if (!length || !arrayAt || !setReference || !defaultResolution)
        return;
    auto list = invoke(canvasList, ui);
    if (!list)
        return;
    auto ref = reinterpret_cast<Scale (*)(Method)>(*defaultResolution)(defaultResolution);
    if (ref.x <= 0 || ref.y <= 0)
        return;
    void *args[] = {&ref};
    auto count = length(list);
    for (int index = 0; index < count && index < 256; ++index) {
        void *at[] = {&index};
        if (auto item = invoke(arrayAt, list, at))
            invoke(setReference, item, args);
    }
}
// The game renders the interface and the 3D scene into separate textures.
// Changing the output surface alone stretches the old UI while its raycasts
// still use the previous camera. Follow the game's graphics resize sequence
// once Unity has committed the new screen size, including same-orientation drags.
bool refreshLayout(uint32_t window, Size size) {
    auto ui = activeComponent(game("UIManager"));
    if (!ui || (uiTexture && !invoke(uiTexture, ui)))
        return false;
    auto before = uiSize(ui);
    invoke(updateOriginalSize);
    invoke(setupSafeArea, ui);
    int direction = (split(window) ? wide(window) : size.x > size.y) ? 3 : 1;
    void *args[] = {&direction};
    invoke(cameraSize, ui, args);
    if (before.x != size.x || before.y != size.y)
        invoke(resizeUiTexture, ui);
    alignCanvases(ui);
    invoke(adjustSafeArea, ui);
    if (auto background = invoke(getBackground))
        invoke(resizeBackground, background);
    if (auto graphics = activeComponent(game("GraphicSettings")))
        invoke(updateSceneTexture, graphics);
    invoke(forceCanvasUpdate);
    auto after = uiSize(ui);
    __android_log_print(ANDROID_LOG_INFO, "UmaShow", "Split resize screen=%dx%d ui=%dx%d -> %dx%d",
                        size.x, size.y, before.x, before.y, after.x, after.y);
    return !after.x || (after.x == size.x && after.y == size.y);
}
void (*tickOriginal)(Obj, Method);
void tick(Obj obj, Method method) {
    tickOriginal(obj, method);
    static uint32_t previous = 0;
    static bool first = true;
    static int refresh = 0;
    uint32_t window = windowSize.load();
    if (!first && previous == window) {
        if (!refresh)
            return;
        int elapsed = refresh++;
        if (elapsed < 8 || elapsed % 4 != 0)
            return;
        auto size = bufferSize();
        auto target = viewport(window);
        if (forceWide(window) && target.y > target.x)
            swap(target.x, target.y);
        if (elapsed < 40 && (abs(size.x - target.x) > 1 || abs(size.y - target.y) > 1))
            return;
        if (elapsed >= 100 || (size.x > 0 && size.y > 0 && refreshLayout(window, size)))
            refresh = 0;
        return;
    }
    bool wasSplit = split(previous);
    bool changeDirection = !wasSplit || wide(previous) != wide(window);
    refresh = (wasSplit || split(window)) ? 1 : 0;
    bool resize = split(window) || wasSplit || systemResolution;
    previous = window;
    first = false;
    if (fps >= 0) {
        void *args[] = {&fps};
        invoke(frameRate, nullptr, args);
    }
    if (aa >= 0) {
        void *args[] = {&aa};
        invoke(antiAlias, nullptr, args);
    }
    if (forceWide(window) || (split(window) && changeDirection)) {
        int target = wide(window) ? 3 : 1;
        void *args[] = {&target};
        invoke(orientation, nullptr, args);
    }
    if (resize && window) {
        auto size = viewport(window);
        bool full = true;
        if (forceWide(window) && size.y > size.x)
            swap(size.x, size.y);
        void *args[] = {&size.x, &size.y, &full};
        invoke(resolution, nullptr, args);
    }
}
void (*resolutionOriginal)(int, int, bool, Method);
void setResolution(int w, int h, bool full, Method m) {
    auto window = windowSize.load();
    if (window && (split(window) || systemResolution)) {
        auto size = viewport(window);
        w = size.x;
        h = size.y;
    }
    if (forceWide(window) && w < h)
        swap(w, h);
    resolutionOriginal(w, h, full, m);
}
void (*orientationOriginal)(int, Method);
void orient(int direction, Method m) {
    auto window = windowSize.load();
    if (split(window))
        direction = wide(window) ? 3 : 1;
    else if (forceWide(window) && (direction == 1 || direction == 2))
        direction = 3;
    orientationOriginal(direction, m);
}
Obj (*changeOriginal)(int, bool, Method);
Obj changeOrientation(int direction, bool force, Method m) {
    auto window = windowSize.load();
    return changeOriginal(split(window) || forceWide(window) ? (wide(window) ? 3 : 1) : direction, force,
                          m);
}
Obj (*resizeOriginal)(Obj, bool, bool, Method);
Obj resizeUI(Obj self, bool portrait, bool show, Method m) {
    auto window = windowSize.load();
    if (split(window) || forceWide(window))
        portrait = !wide(window);
    return resizeOriginal(self, portrait, show && guide && !forceWide(window) && !split(window), m);
}
void (*scaleOriginal)(Obj, Method);
void fitCanvas(Obj self, Method m) {
    uint32_t window = windowSize.load();
    if (split(window) || forceWide(window)) {
        auto ref = reinterpret_cast<Scale (*)(Obj, Method)>(*reference)(self, reference);
        auto size = bufferSize();
        if (ref.x > 0 && ref.y > 0 && size.x > 0 && size.y > 0) {
            // Fit both axes; never stretch a portrait HUD across a wide split.
            if ((ref.x > ref.y) != wide(window))
                swap(ref.x, ref.y);
            float scale = min(size.x / ref.x, size.y / ref.y);
            if (!split(window))
                scale *= uiScale;
            if (isfinite(scale) && scale > 0) {
                reinterpret_cast<void (*)(Obj, float, Method)> (*setScale)(self, scale, setScale);
                return;
            }
        }
    }
    scaleOriginal(self, m);
}
void (*frameOriginal)(int, Method), (*aaOriginal)(int, Method);
void setFPS(int, Method m) { frameOriginal(fps, m); }
void setAA(int, Method m) { aaOriginal(aa, m); }
void (*animationOriginal)(int, float, float, Method);
void animate(int kind, float dt, float delta, Method m) {
    animationOriginal(kind, dt * animationScale, delta * animationScale, m);
}
void (*qualityOriginal)(Obj, int, bool, Method);
void graphics(Obj self, int, bool, Method m) { qualityOriginal(self, quality, true, m); }
Size (*renderOriginal)(Obj, bool, Method);
Size render(Obj self, bool force, Method m) {
    auto size = renderOriginal(self, force, m);
    return {int(roundf(size.x * renderScale)), int(roundf(size.y * renderScale))};
}
void (*springOriginal)(Obj, int, Method);
void springMode(Obj self, int, Method m) { springOriginal(self, mode, m); }
int (*springGetOriginal)(Obj, Method);
int springGet(Obj, Method) { return mode; }

void displayHooks() {
    adaptive = enabled("autoFitWindow");
    landscape = enabled("forceLandscape");
    systemResolution = enabled("uiUseSystemResolution");
    guide = enabled("uiLoadingShowOrientationGuide", true);
    uiScale = clamp(settings.value("forceLandscapeUiScale", 1.f), .1f, 2.f);
    animationScale = clamp(settings.value("uiAnimationScale", 1.f), .1f, 10.f);
    renderScale = clamp(settings.value("resolution3dScale", 1.f), .1f, 3.f);
    fps = clamp(value("maxFps"), -1, 144);
    aa = value("antiAliasing");
    mode = value("cySpringUpdateMode");
    if (mode == -1 && fps > 30)
        mode = 1;
    quality = value("graphicsQuality");
    if (fps >= 0) {
        frameRate = lookup(unity("Application"), "set_targetFrameRate", 1, true);
        replace(frameRate, setFPS, frameOriginal, "帧率");
    }
    if (aa >= 0) {
        antiAlias = lookup(unity("QualitySettings"), "set_antiAliasing", 1, true);
        replace(antiAlias, setAA, aaOriginal, "抗锯齿");
    }
    if (animationScale != 1.f)
        replace(lookup({"DOTween.dll", "DG.Tweening.Core", "TweenManager"}, "Update", 3, true), animate,
                animationOriginal, "动画速度");
    if (quality >= 0)
        replace(lookup(game("GraphicSettings"), "ApplyGraphicsQuality", 2), graphics, qualityOriginal,
                "画质");
    if (renderScale != 1.f)
        replace(lookup(game("GraphicSettings"), "GetVirtualResolution3D", 1), render, renderOriginal,
                "3D 分辨率");
    if (mode >= 0) {
        replace(lookup(spring, "set_SpringUpdateMode", 1), springMode, springOriginal, "物理模式");
        replace(lookup(spring, "get_SpringUpdateMode", 0), springGet, springGetOriginal, "物理模式");
    }
    if (adaptive || landscape || systemResolution) {
        resolution = lookup(unity("Screen"), "SetResolution", 3, true);
        replace(resolution, setResolution, resolutionOriginal, "窗口分辨率");
    }
    if (adaptive || landscape) {
        orientation = lookup(unity("Screen"), "set_orientation", 1, true);
        replace(orientation, orient, orientationOriginal, "画面方向");
        replace(lookup(game("Screen"), "ChangeScreenOrientation", 2, true), changeOrientation,
                changeOriginal, "游戏方向");
        reference = lookup(scaler, "get_referenceResolution", 0);
        setScale = lookup(scaler, "SetScaleFactor", 1);
        screenWidth = lookup(unity("Screen"), "get_width", 0, true);
        screenHeight = lookup(unity("Screen"), "get_height", 0, true);
        if (adaptive) {
            replace(lookup(game("Screen"), "get_IsVertical", 0, true), isVertical, verticalOriginal,
                    "分屏布局方向");
            findActive = lookup(unity("Object"), "FindObjectOfType", 1, true, 0x12);
            updateOriginalSize = lookup(game("Screen"), "UpdateOriginalScreenSize", 0, true);
            setupSafeArea = lookup(game("UIManager"), "SetupSafeArea", 0);
            canvasList = lookup(game("UIManager"), "GetCanvasScalerList", 0);
            defaultResolution = lookup(game("UIManager"), "get_DefaultResolution", 0, true);
            arrayAt = lookup({"mscorlib.dll", "System", "Array"}, "GetValue", 1, false, 0x08);
            setReference = lookup(scaler, "set_referenceResolution", 1);
            getBackground = lookup(game("UIManager"), "get_BGManager", 0, true);
            resizeBackground = lookup(game("BGManager"), "OnChangeResolutionByGraphicsSettings", 0);
            forceCanvasUpdate = lookup({"UnityEngine.UIModule.dll", "UnityEngine", "Canvas"},
                                       "ForceUpdateCanvases", 0, true);
            adjustSafeArea = lookup(game("UIManager"), "AdjustSafeArea", 0);
            cameraSize = lookup(game("UIManager"), "SetCameraSizeByOrientation", 1);
            resizeUiTexture = lookup(game("UIManager"), "ResizeRenderTexture", 0);
            uiTexture = lookup(game("UIManager"), "get_UITexture", 0);
            textureWidth = lookup(unity("RenderTexture"), "get_width", 0);
            textureHeight = lookup(unity("RenderTexture"), "get_height", 0);
            updateSceneTexture = lookup(game("GraphicSettings"), "Update3DRenderTexture", 0);
            if (!findActive || !adjustSafeArea || !resizeUiTexture || !updateSceneTexture)
                warn("分屏画面刷新");
            replace(lookup(unity("Screen"), "get_safeArea", 0, true), unityArea, unityAreaOriginal,
                    "安全区域");
            if (replace(lookup(game("UIManager"), "GetSafeAreaSourceScreenSize", 0), areaSource,
                        sourceOriginal, "布局尺寸"))
                replace(lookup(game("UIManager"), "GetSafeArea", 1), gameArea, areaOriginal,
                        "布局安全区域");
        }
        if (reference && setScale)
            replace(lookup(scaler, "HandleScaleWithScreenSize", 0), fitCanvas, scaleOriginal, "界面适配");
        else
            warn("界面适配");
    }
    if (adaptive || landscape || !guide)
        replace(lookup(game("UIManager"), "WaitResizeUI", 2), resizeUI, resizeOriginal, "旋转提示");
    if (fps >= 0 || aa >= 0 || adaptive || systemResolution || landscape)
        replace(lookup(game("GameSystem"), "FixedUpdate", 0), tick, tickOriginal, "窗口更新");
}

// Never access account or request data. Translation is limited to static UI
// and the same four master text tables that Localify dictionaries cover.
unordered_map<string, string> translations, names;
unordered_map<int, string> textIds;
bool hashKeys, nameKeys, dumpStatic;
string logDir;
mutex entriesMutex;
unordered_set<string> written;
string hashKey(const u16string &s) {
    uint64_t hash = 14695981039346656037ULL;
    for (char16_t c : s) {
        hash = (hash ^ (c & 255)) * 1099511628211ULL;
        hash = (hash ^ (c >> 8)) * 1099511628211ULL;
    }
    return to_string(hash);
}
void dictionary(const string &file, unordered_map<string, string> &target) {
    if (file.empty())
        return;
    try {
        ifstream input(file);
        auto content = Json::parse(input);
        if (!content.is_object()) {
            warn("词典格式");
            return;
        }
        if (!content.value("_enabled", true))
            return;
        if (path("gameVersion").find(content.value("_supportVersion", "")) != 0) {
            warn("词典版本");
            return;
        }
        for (auto &[key, v] : content.items()) {
            if (!key.empty() && key[0] != '_' && v.is_string())
                target.emplace(key, v.get<string>());
        }
    } catch (...) {
        warn("词典格式");
    }
}
void record(const string &name, const string &key, const u16string &value) {
    if (logDir.empty() || key.empty() || value.empty())
        return;
    lock_guard<mutex> lock(entriesMutex);
    if (written.size() >= 50000 || !written.insert(name + ":" + key).second)
        return;
    ofstream out(logDir + "/" + name + ".jsonl", ios::app);
    if (out)
        out << Json{{key, utf8(value)}}.dump() << '\n';
}
Obj translate(Obj s, int id = -1) {
    if (!s)
        return s;
    auto original = characters(s);
    if (original.empty())
        return s;
    bool named = id >= 0 && nameKeys;
    const auto &dict = named ? names : translations;
    string key;
    if (named) {
        auto it = textIds.find(id);
        if (it == textIds.end())
            return s;
        key = it->second;
    } else
        key = id < 0 || hashKeys ? hashKey(original) : to_string(id);
    if (id >= 0 && dumpStatic)
        record("static", key, original);
    auto it = dict.find(key);
    if (it == dict.end()) {
        record("missing", key, original);
        return s;
    }
    auto result = str(it->second);
    return result ? result : s;
}
Obj (*localizedOriginal)(int, Method);
Obj localized(int id, Method m) { return translate(localizedOriginal(id, m), id); }
mutex queryMutex;
unordered_set<Obj> textQueries;
void (*setupOriginal)(Obj, Obj, Obj, Method);
void setup(Obj self, Obj connection, Obj sql, Method m) {
    setupOriginal(self, connection, sql, m);
    auto statement = characters(sql);
    lock_guard<mutex> lock(queryMutex);
    textQueries.erase(self);
    for (auto table :
         {u"text_data", u"character_system_text", u"race_jikkyo_comment", u"race_jikkyo_message"})
        if (statement.find(table) != u16string::npos) {
            textQueries.insert(self);
            break;
        }
}
void (*disposeOriginal)(Obj, Method);
void dispose(Obj self, Method m) {
    {
        lock_guard<mutex> lock(queryMutex);
        textQueries.erase(self);
    }
    disposeOriginal(self, m);
}
Obj (*getTextOriginal)(Obj, int, Method);
Obj getText(Obj self, int column, Method m) {
    auto s = getTextOriginal(self, column, m);
    {
        lock_guard<mutex> lock(queryMutex);
        if (!textQueries.count(self))
            return s;
    }
    return translate(s);
}
void textHooks() {
    hashKeys = enabled("staticEntriesUseHash");
    nameKeys = enabled("staticEntriesUseTextIdName");
    dumpStatic = enabled("dumpStaticEntries");
    logDir = path("logDir");
    if (settings.contains("dicts"))
        for (auto &file : settings.at("dicts"))
            dictionary(file.get<string>(), translations);
    if (nameKeys)
        dictionary(path("textIdDict"), names);
    if (translations.empty() && names.empty() && logDir.empty())
        return;
    if (nameKeys) {
        auto fields = symbol<Obj (*)(Obj, Obj *)>("il2cpp_class_get_fields");
        auto flags = symbol<uint32_t (*)(Obj)>("il2cpp_field_get_flags");
        auto get = symbol<void (*)(Obj, void *)>("il2cpp_field_static_get_value");
        auto name = symbol<const char *(*)(Obj)>("il2cpp_field_get_name");
        auto type = klass(game("TextId"));
        if (type && fields && flags && get && name) {
            Obj it = nullptr;
            while (auto field = fields(type, &it))
                if ((flags(field) & 0x50) == 0x50) {
                    int64_t id = 0;
                    get(field, &id);
                    textIds.emplace(int(id), name(field));
                }
        }
        if (textIds.empty())
            warn("TextId 名称");
    }
    auto getter = lookup(game("Localize"), "Get", 1, true, 0x11);
    if (!getter)
        getter = lookup(game("LocalizeExtention"), "Text", 1, true, 0x11);
    replace(getter, localized, localizedOriginal, "静态文本");
    if (!translations.empty() || !logDir.empty()) {
        if (replace(lookup(query, "Dispose", 0), dispose, disposeOriginal, "数据库文本") &&
            replace(lookup(query, "_Setup", 2), setup, setupOriginal, "数据库文本"))
            replace(lookup(query, "GetText", 1), getText, getTextOriginal, "数据库文本");
    }
}

unordered_map<string, string> assets;
Method openBundle, loadAsset, assignDefault, setFont, setTmpFont, contains;
struct Resource {
    string file;
    uint32_t handle = 0;
    bool attempted = false;
    Obj get() {
        static auto keep = symbol<uint32_t (*)(Obj, bool)>("il2cpp_gchandle_new");
        static auto target = symbol<Obj (*)(uint32_t)>("il2cpp_gchandle_get_target");
        if (!keep || !target || file.empty())
            return nullptr;
        if (!attempted) {
            attempted = true;
            void *args[] = {str(file)};
            auto obj = invoke(openBundle, nullptr, args);
            if (obj)
                handle = keep(obj, false);
        }
        return handle ? target(handle) : nullptr;
    }
} fonts, replacements;
string basenameOf(Obj s) {
    auto full = utf8(characters(s));
    auto last = full.find_last_of("/\\");
    return last == string::npos ? full : full.substr(last + 1);
}
Obj substitute(Obj name) {
    auto it = assets.find(basenameOf(name));
    return it == assets.end() ? nullptr : str(it->second);
}
Obj (*loadFileOriginal)(Obj, Method);
Obj loadFile(Obj name, Method m) {
    auto path = substitute(name);
    if (path)
        if (auto result = loadFileOriginal(path, m))
            return result;
    return loadFileOriginal(name, m);
}
Obj (*resolveOriginal)(Obj, int, Obj, Method);
Obj resolve(Obj self, int kind, Obj name, Method m) {
    auto path = substitute(name);
    return path ? path : resolveOriginal(self, kind, name, m);
}
Obj (*loadOriginal)(Obj, Obj, Obj, Method);
Obj load(Obj self, Obj name, Obj type, Method m) {
    auto replacement = replacements.get();
    if (replacement && replacement != self) {
        auto filename = str(basenameOf(name));
        if (filename &&
            reinterpret_cast<bool (*)(Obj, Obj, Method)>(*contains)(replacement, filename, contains))
            if (auto asset = loadOriginal(replacement, filename, type, m))
                return asset;
    }
    return loadOriginal(self, name, type, m);
}
void applyFont(Obj self, const string &name, Class type, Method setter) {
    auto fontBundle = fonts.get();
    if (!fontBundle || name.empty())
        return;
    void *args[] = {str(name), objectType(type)};
    if (!args[0] || !args[1])
        return;
    auto font = invoke(loadAsset, fontBundle, args);
    if (font)
        invoke(setter, self, &font);
}
void (*awakeOriginal)(Obj, Method), (*tmpOriginal)(Obj, Method);
void awake(Obj self, Method m) {
    awakeOriginal(self, m);
    if (assignDefault)
        invoke(assignDefault, self);
    else
        applyFont(self, path("fontAssetName"),
                  {"UnityEngine.TextRenderingModule.dll", "UnityEngine", "Font"}, setFont);
}
void tmpAwake(Obj self, Method m) {
    tmpOriginal(self, m);
    applyFont(self, path("tmproFontAssetName"), {"Unity.TextMeshPro.dll", "TMPro", "TMP_FontAsset"},
              setTmpFont);
}
void assetHooks() {
    auto directory = path("replaceAssetsPath");
    fonts.file = path("fontAssetBundlePath");
    replacements.file = path("replaceAssetBundleFilePath");
    bool builtin = enabled("replaceToBuiltinFont");
    bool custom = enabled("replaceToCustomFont");
    if (directory.empty() && !builtin && !custom && replacements.file.empty())
        return;
    openBundle = lookup(bundle, "LoadFromFile", 1, true);
    loadAsset = lookup(bundle, "LoadAsset", 2);
    if (!directory.empty()) {
        error_code ec;
        for (auto &entry : filesystem::directory_iterator(directory, ec)) {
            if (entry.is_regular_file(ec) && !entry.is_symlink(ec))
                assets.emplace(entry.path().filename().string(), entry.path().string());
        }
        if (ec || assets.empty())
            warn("资源目录");
        replace(openBundle, loadFile, loadFileOriginal, "资源文件");
        replace(lookup({"_Cyan.dll", "Cyan.LocalFile", "PathResolver"}, "GetLocalPath", 2), resolve,
                resolveOriginal, "资源路径");
    }
    if (!replacements.file.empty()) {
        contains = lookup(bundle, "Contains", 1);
        if (openBundle && contains)
            replace(loadAsset, load, loadOriginal, "替换资源包");
        else
            warn("替换资源包");
    }
    if (builtin)
        assignDefault = lookup(text, "AssignDefaultFont", 0);
    if (custom && (fonts.file.empty() || !loadAsset || !openBundle ||
                   (path("fontAssetName").empty() && path("tmproFontAssetName").empty()))) {
        warn("字体包或资源名");
        return;
    }
    if (builtin || (custom && !path("fontAssetName").empty())) {
        setFont = lookup(text, "set_font", 1);
        if (builtin ? bool(assignDefault) : bool(setFont))
            replace(lookup(game("TextCommon"), "Awake", 0), awake, awakeOriginal, "字体");
        else
            warn("字体");
    }
    if (custom && !path("tmproFontAssetName").empty()) {
        setTmpFont = lookup(tmp, "set_font", 1);
        if (setTmpFont)
            replace(lookup(game("TextMeshProUguiCommon"), "Awake", 0), tmpAwake, tmpOriginal, "TMP 字体");
        else
            warn("TMP 字体");
    }
}

Obj field(Obj self, const char *name, int expected = 0) {
    static auto cls = symbol<Obj (*)(Obj)>("il2cpp_object_get_class");
    static auto find = symbol<Obj (*)(Obj, const char *)>("il2cpp_class_get_field_from_name");
    static auto get = symbol<Obj (*)(Obj, Obj)>("il2cpp_field_get_value_object");
    static auto fieldType = symbol<Obj (*)(Obj)>("il2cpp_field_get_type");
    static auto type = symbol<int (*)(Obj)>("il2cpp_type_get_type");
    if (!self || !cls || !find || !get || !fieldType || !type)
        return nullptr;
    auto f = find(cls(self), name);
    if (!f || (expected && type(fieldType(f)) != expected))
        return nullptr;
    return get(f, self);
}
int integer(Obj boxed) {
    static auto unbox = symbol<int *(*)(Obj)>("il2cpp_object_unbox");
    return boxed && unbox ? *unbox(boxed) : -1;
}
Method instanceMethod(Obj self, const char *name, int args) {
    static auto cls = symbol<Obj (*)(Obj)>("il2cpp_object_get_class");
    static auto find = symbol<Method (*)(Obj, const char *, int)>("il2cpp_class_get_method_from_name");
    return self && cls && find ? find(cls(self), name, args) : nullptr;
}
Method lines;
void (*audioOriginal)(Obj, Method);
void voice(Obj self, Method m) {
    audioOriginal(self, m);
    auto sheet = characters(field(self, "_cueSheet", 0x0e));
    if (sheet.empty() || sheet.find(u"_home_") != u16string::npos ||
        sheet.find(u"_gacha_") != u16string::npos || sheet.find(u"_title_") != u16string::npos)
        return;
    auto cue = integer(field(self, "<CueId>k__BackingField", 8));
    if (cue < 0)
        return;
    int id = 0, count = 0;
    for (auto c : sheet) {
        if (c < u'0' || c > u'9') {
            id = 0;
            count = 0;
            continue;
        }
        if (count < 4)
            id = id * 10 + (c - u'0');
        if (++count == 6)
            break;
    }
    if (count != 6 || !id)
        return;
    void *params[] = {&id};
    auto list = invoke(lines, nullptr, params);
    auto size = integer(invoke(instanceMethod(list, "get_Count", 0), list));
    auto item = instanceMethod(list, "get_Item", 1);
    if (!item || size > 4096)
        return;
    for (int i = 0; i < size; i++) {
        void *args[] = {&i};
        auto row = invoke(item, list, args);
        if (integer(field(row, "CueId", 8)) != cue || characters(field(row, "CueSheet", 0x0e)) != sheet)
            continue;
        auto sentence = characters(field(row, "Text", 0x0e));
        if (!sentence.empty())
            caption(sentence.data(), sentence.size());
        break;
    }
}
void blocked() {
    constexpr char16_t message[] = u"UmaShow 已禁止抽卡";
    caption(message, sizeof(message) / sizeof(char16_t) - 1);
}
void rejectClick(Obj, Method) { blocked(); }
void rejectDraw(Obj, Obj, Obj, Method) { blocked(); }
void (*clicks[4])(Obj, Method);
void (*draw)(Obj, Obj, Obj, Method);
bool skip(Obj callback) {
    if (!hideLoading)
        return false;
    if (!callback)
        return true;
    auto run = instanceMethod(callback, "Invoke", 0);
    if (!run)
        return false;
    invoke(run, callback);
    return true;
}
int loadingType(int type) {
    auto window = windowSize.load();
    return type == 2 && (!guide || forceWide(window) || split(window)) ? 0 : type;
}
// Current CN uses Nullable<float> and three additional custom transition objects.
struct Duration {
    float value;
    bool present;
};
static_assert(sizeof(Duration) == 8);
void (*show7Original)(Obj, int, Obj, Duration, int, Obj, Obj, Obj, Method);
void show7(Obj self, int type, Obj done, Duration time, int ease, Obj in, Obj loop, Obj out, Method m) {
    if (!skip(done))
        show7Original(self, loadingType(type), done, time, ease, in, loop, out, m);
}
void (*hide4Original)(Obj, Obj, Duration, int, Obj, Method);
void hide4(Obj self, Obj done, Duration time, int ease, Obj unloaded, Method m) {
    if (!hideLoading) {
        hide4Original(self, done, time, ease, unloaded, m);
        return;
    }
    if (!skip(done)) {
        hide4Original(self, done, time, ease, unloaded, m);
        return;
    }
    skip(unloaded);
}
void (*show3Original)(Obj, int, Obj, float, Method);
void show3(Obj self, int type, Obj done, float time, Method m) {
    if (!skip(done))
        show3Original(self, loadingType(type), done, time, m);
}
void (*show4Original)(Obj, int, Obj, Duration, int, Method);
void show4(Obj self, int type, Obj done, Duration time, int ease, Method m) {
    if (!skip(done))
        show4Original(self, loadingType(type), done, time, ease, m);
}
void (*hide1Original)(Obj, Obj, Method);
void hide1(Obj self, Obj done, Method m) {
    if (!skip(done))
        hide1Original(self, done, m);
}
void (*hide3Original)(Obj, Obj, Duration, int, Method);
void hide3(Obj self, Obj done, Duration time, int ease, Method m) {
    if (!skip(done))
        hide3Original(self, done, time, ease, m);
}
void interfaceHooks() {
    if (enabled("characterSystemTextCaption")) {
        lines = lookup(game("MasterCharacterSystemText"), "GetByCharaId", 1, true, 8);
        if (lines)
            replace(lookup(audio, "SetParameter", 0), voice, audioOriginal, "语音字幕");
        else
            warn("语音字幕");
    }
    if (enabled("blockGacha")) {
        replace(lookup(game("GachaExecutor"), "Execute", 2), rejectDraw, draw, "禁止抽卡");
        const char *actions[] = {"OpenGachaConfirmDialog", "OpenStepupGachaFirstConfirmDialog",
                                 "OpenStepupGachaLastConfirmDialog",
                                 "OpenStepupGachaGuaranteeConfirmDialog"};
        for (int i = 0; i < 4; i++)
            replace(lookup(game("PartsGachaButton"), actions[i], 0), rejectClick, clicks[i], "抽卡入口");
    }
    bool hide = enabled("hideNowLoading");
    if (hide || !guide || landscape) {
        Class screen = game("NowLoading");
        if (auto seven = lookup(screen, "Show", 7)) {
            if (replace(seven, show7, show7Original, "加载提示") && hide)
                hideLoading = replace(lookup(screen, "Hide", 4), hide4, hide4Original, "隐藏加载画面");
        } else if (auto four = lookup(screen, "Show", 4)) {
            if (replace(four, show4, show4Original, "加载提示") && hide)
                hideLoading = replace(lookup(screen, "Hide", 3), hide3, hide3Original, "隐藏加载画面");
        } else if (replace(lookup(screen, "Show", 3), show3, show3Original, "加载提示") && hide)
            hideLoading = replace(lookup(screen, "Hide", 1), hide1, hide1Original, "隐藏加载画面");
    }
}
} // namespace

void windowChanged(int width, int height, bool multi, bool adjusted) {
    if (width > 0 && height > 0 && width <= 16383 && height <= 32767)
        windowSize.store((multi ? 0x80000000U : 0U) | (adjusted ? 0x40000000U : 0U) |
                         (uint32_t(width) << 16) | uint32_t(height));
}

std::string applyDisplay(void *runtime, void *current, Hook hook, const std::string &profile,
                         Caption notify) {
    lib = runtime;
    domain = current;
    install = hook;
    caption = notify;
    settings = Json::parse(profile);
    displayHooks();
    textHooks();
    assetHooks();
    interfaceHooks();
    return failed;
}
