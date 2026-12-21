#include <android/log.h>
#include <atomic>
#include <chrono>
#include <cstring>
#include <dlfcn.h>
#include <jni.h>
#include <thread>
#include "display.h"

// LSPosed native module API v1. The framework supplies the hook implementation.
using Loaded = void (*)(const char *, void *);
struct NativeAPI {
    uint32_t version;
    Hook hook;
};

namespace {
Hook install;
JavaVM *vm;
jclass receiver;
jmethodID offer;
jmethodID caption;
std::string issues;
std::atomic<void *> runtime{nullptr};
std::atomic_flag started = ATOMIC_FLAG_INIT;
void *responseOriginal;

struct ByteArray {
    void *klass, *monitor, *bounds;
    uintptr_t length;
    jbyte data[];
};

ByteArray *observe(ByteArray *input, const void *method) {
    auto result = reinterpret_cast<decltype(&observe)>(responseOriginal)(input, method);
    if (!result || !result->length || result->length > 8 * 1024 * 1024 || !receiver || !offer)
        return result;

    JNIEnv *env = nullptr;
    bool attach = vm->GetEnv(reinterpret_cast<void **>(&env), JNI_VERSION_1_6) == JNI_EDETACHED;
    if (attach && vm->AttachCurrentThread(&env, nullptr) != JNI_OK)
        return result;
    if (env && !env->ExceptionCheck()) {
        auto copy = env->NewByteArray(result->length);
        if (copy) {
            env->SetByteArrayRegion(copy, 0, result->length, result->data);
            env->CallStaticVoidMethod(receiver, offer, copy);
            env->DeleteLocalRef(copy);
        }
        if (env->ExceptionCheck())
            env->ExceptionClear();
    }
    if (attach)
        vm->DetachCurrentThread();
    return result;
}

// Runs on the module's dedicated Java worker. The runtime can be loaded
// several times before Unity has created its domain. Never patch its entry
// point or run game code from a library-loader callback.
void notify(const char16_t *text, int length) {
    JNIEnv *env = nullptr;
    if (!caption || vm->GetEnv(reinterpret_cast<void **>(&env), JNI_VERSION_1_6) != JNI_OK || !env ||
        env->ExceptionCheck())
        return;
    auto message = env->NewString(reinterpret_cast<const jchar *>(text), length);
    if (message) {
        env->CallStaticVoidMethod(receiver, caption, message);
        env->DeleteLocalRef(message);
    }
    if (env->ExceptionCheck())
        env->ExceptionClear();
}

bool subscribe(void *handle, const std::string &profile) {
    auto domain = reinterpret_cast<void *(*)()>(dlsym(handle, "il2cpp_domain_get"));
    auto attach = reinterpret_cast<void *(*)(void *)>(dlsym(handle, "il2cpp_thread_attach"));
    auto detach = reinterpret_cast<void (*)(void *)>(dlsym(handle, "il2cpp_thread_detach"));
    auto open =
        reinterpret_cast<void *(*)(void *, const char *)>(dlsym(handle, "il2cpp_domain_assembly_open"));
    auto image = reinterpret_cast<void *(*)(void *)>(dlsym(handle, "il2cpp_assembly_get_image"));
    auto find = reinterpret_cast<void *(*)(void *, const char *, const char *)>(
        dlsym(handle, "il2cpp_class_from_name"));
    auto lookup = reinterpret_cast<void **(*)(void *, const char *, int)>(
        dlsym(handle, "il2cpp_class_get_method_from_name"));
    if (!domain || !attach || !detach || !open || !image || !find || !lookup) {
        __android_log_write(ANDROID_LOG_WARN, "UmaShow", "Unity API unavailable");
        return false;
    }
    void *current = nullptr;
    for (int i = 0; i < 100 && !current; ++i) {
        current = domain();
        if (!current)
            std::this_thread::sleep_for(std::chrono::milliseconds(200));
    }
    if (!current)
        return false;
    void *thread = attach(current);
    if (!thread)
        return false;
    auto assembly = open(current, "umamusume.dll");
    auto img = assembly ? image(assembly) : nullptr;
    auto helper = img ? find(img, "Gallop", "HttpHelper") : nullptr;
    auto method = helper ? lookup(helper, "DecompressResponse", 1) : nullptr;
    bool ok =
        method && *method && install(*method, reinterpret_cast<void *>(observe), &responseOriginal) == 0;
    if (ok) {
        try {
            issues = applyDisplay(handle, current, install, profile, notify);
        } catch (...) {
            issues = "配置解析";
        }
    }
    detach(thread);
    return ok;
}

void loaded(const char *path, void *handle) {
    if (!path || !handle || !install)
        return;
    const char *base = strrchr(path, '/');
    if (strcmp(base ? base + 1 : path, "libil2cpp.so") == 0)
        runtime.store(handle, std::memory_order_release);
}
} // namespace

extern "C" JNIEXPORT jboolean JNICALL
Java_io_github_mikumifa_umashow_GameModule_startMonitor(JNIEnv *env, jclass, jbyteArray config) {
    using namespace std::chrono_literals;
    if (started.test_and_set())
        return JNI_FALSE;
    for (int i = 0; i < 300; ++i) {
        auto handle = runtime.load(std::memory_order_acquire);
        if (handle) {
            std::this_thread::sleep_for(2s);
            if (runtime.load(std::memory_order_acquire) != handle)
                continue;
            std::string profile(env->GetArrayLength(config), '\0');
            env->GetByteArrayRegion(config, 0, profile.size(), reinterpret_cast<jbyte *>(profile.data()));
            return subscribe(handle, profile) ? JNI_TRUE : JNI_FALSE;
        }
        std::this_thread::sleep_for(200ms);
    }
    return JNI_FALSE;
}

extern "C" JNIEXPORT jstring JNICALL
Java_io_github_mikumifa_umashow_GameModule_settingsIssues(JNIEnv *env, jclass) {
    return env->NewStringUTF(issues.c_str());
}

extern "C" JNIEXPORT void JNICALL Java_io_github_mikumifa_umashow_GameModule_resize(JNIEnv *, jclass,
                                                                                    jint w, jint h,
                                                                                    jboolean split,
                                                                                    jboolean adjusted) {
    windowChanged(w, h, split, adjusted);
}

extern "C" JNIEXPORT Loaded native_init(const NativeAPI *api) {
    if (!api || !api->hook)
        return nullptr;
    install = api->hook;
    return loaded;
}

extern "C" JNIEXPORT jint JNI_OnLoad(JavaVM *javaVm, void *) {
    vm = javaVm;
    JNIEnv *env;
    if (vm->GetEnv(reinterpret_cast<void **>(&env), JNI_VERSION_1_6) != JNI_OK)
        return JNI_ERR;
    auto cls = env->FindClass("io/github/mikumifa/umashow/GameModule");
    if (!cls)
        return JNI_ERR;
    receiver = static_cast<jclass>(env->NewGlobalRef(cls));
    offer = env->GetStaticMethodID(cls, "offer", "([B)V");
    caption = env->GetStaticMethodID(cls, "caption", "(Ljava/lang/String;)V");
    return offer ? JNI_VERSION_1_6 : JNI_ERR;
}
