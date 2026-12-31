"""Serve UAF charts in decimal notation using TensorBoard's standard CLI flags.

From the training host's UmaShow root:
CUDA_VISIBLE_DEVICES=-1 .venv/bin/python training/uaf/serve_tensorboard.py \
    --host 127.0.0.1 --port 6007 --logdir training/uaf/runs/tree-v1 --reload_interval 30

Only this process's in-memory frontend changes. The installed package and event
files are untouched. Use the standard tensorboard command for the original UI.
"""
import hashlib
import io
import re
import zipfile

from absl import app
from tensorboard import assets, default, main_lib, program
from tensorboard.plugins.base_plugin import FlagsError


def decimal_js(source, expected):
    # TensorBoard 2.21 selects d3's .2~e for |x| >= 10000 or |x| < .001.
    # Preserve the table's four decimal places for scores. Use significant
    # figures for small metrics so that a learning rate of .000015 stays visible.
    def formatter(match):
        d3 = match[1]
        return (f'((score,tiny)=>x=>Math.abs(x)>=1e4?score(x):tiny(x))'
                f'({d3}(",.4~f"),{d3}(".5~r"))')

    source, count = re.subn(r'([\w$]+)\("\.2~e"\)', formatter, source)
    if count != expected:
        raise ValueError(f"Unexpected TensorBoard formatters: {count} instead of {expected}")
    return source


def refresh_hash(source, name, content):
    # These URLs are cached in browsers even after a TensorBoard restart.
    digest = hashlib.sha256(content).hexdigest()[:12]
    prefix = name + "?_file_hash="
    source, count = re.subn(re.escape(prefix) + r"[0-9a-f]+", prefix + digest, source)
    if count != 1:
        raise ValueError(f"Unexpected TensorBoard asset link for {name}")
    return source


def chart_assets():
    provider = assets.get_default_assets_zip_provider()
    output = io.BytesIO()
    with provider() as handle, zipfile.ZipFile(handle) as src, zipfile.ZipFile(output, "w") as dest:
        worker = decimal_js(src.read("chart_worker.js").decode(), 1).encode()
        main = decimal_js(src.read("index.js").decode(), 3)
        # The scalar table has a separate Intl formatter that rounds tiny
        # values to zero. Reuse the scalar tooltip for those values.
        old = "function HI(t){return HOe.format(t)}"
        if main.count(old) != 1:
            raise ValueError("Unexpected TensorBoard scalar table formatter")
        main = main.replace(old, "function HI(t){return Math.abs(t)<.001?Zte(t):HOe.format(t)}")
        main = refresh_hash(main, "chart_worker.js", worker).encode()
        html = refresh_hash(src.read("index.html").decode(), "index.js", main).encode()
        changes = {"index.html": html, "index.js": main, "chart_worker.js": worker}
        for name in src.namelist():
            dest.writestr(name, changes[name] if name in changes else src.read(name))
    output.seek(0)
    return output


if __name__ == "__main__":
    main_lib.global_init()
    board = program.TensorBoard(plugins=default.get_plugins(), assets_zip_provider=chart_assets)
    try:
        app.run(board.main, flags_parser=board.configure)
    except FlagsError as error:
        raise SystemExit(str(error)) from error
