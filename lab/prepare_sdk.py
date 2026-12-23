"""Install the pinned web-client SDK at build time, never from a vault session."""
import hashlib
import io
from pathlib import Path
import sys
import tarfile
import urllib.request

VERSION = "0.2.0-main.1277"
URL = f"https://registry.npmjs.org/@bitwarden/sdk-internal/-/sdk-internal-{VERSION}.tgz"
DIGEST = "2808431d9c9a81c2f668d56b69a7ac063e4a0ca97ee09aaef80278725930ddb942c682a1c99ddb713905be138c2a3af17a6245129d7173ea35fde847341adf8d"
FILES = {
    "bitwarden_wasm_internal_bg.js": "8254dff3512d5e594142908fe58bde2af5b83a00a658c47b7888a39035c95fc1",
    "bitwarden_wasm_internal_bg.wasm": "5d1bac9dcecdbf8f8995f34e4a10a87b94a0895923b4f457f427497d03435794",
    "LICENSE": "e8817b4f2d754463eb84d8746eeebe9f69f4b10beb12b2cb332fae32ec3dcd5f",
}
ROOT = Path(__file__).resolve().parents[1] / "web/items/sdk"


def verify():
    for name, digest in FILES.items():
        path = ROOT / name
        if not path.is_file() or hashlib.sha256(path.read_bytes()).hexdigest() != digest:
            raise RuntimeError("Missing or incorrect V2 SDK. Run python3 lab/prepare_sdk.py")


def install(archive=None):
    if archive:
        raw = Path(archive).read_bytes()
    else:
        with urllib.request.urlopen(URL, timeout=60) as response:
            raw = response.read(32 * 1024 * 1024)
    if hashlib.sha512(raw).hexdigest() != DIGEST:
        raise RuntimeError("SDK archive mismatch")
    ROOT.mkdir(exist_ok=True)
    with tarfile.open(fileobj=io.BytesIO(raw), mode="r:gz") as source:
        for name in FILES:
            member = source.getmember("package/" + name)
            if not member.isfile() or (ROOT / name).is_symlink():
                raise RuntimeError("Invalid SDK asset")
            (ROOT / name).write_bytes(source.extractfile(member).read())
    verify()


if __name__ == "__main__":
    if sys.argv[1:] == ["--verify"]:
        verify()
    else:
        install(*sys.argv[1:])
