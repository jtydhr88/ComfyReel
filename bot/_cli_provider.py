import asyncio
import os
import shutil
import sys
import time
from abc import abstractmethod
from pathlib import Path
from typing import Optional

from ._cli_common import PROBE_CACHE_S, base_spawn_env, kill_process_tree, run_command
from .providers import AgentProvider, ProviderStatus, TurnHandle

VERSION_TIMEOUT_S = 15.0


def find_cli(name: str, *extra: Path) -> Optional[str]:
    if sys.platform == "win32" and (exe := shutil.which(f"{name}.exe")):
        return exe
    if found := shutil.which(name):
        return found
    home = Path.home()
    nvm = home / ".nvm" / "versions" / "node"
    candidates = [
        *extra,
        home / ".local" / "bin" / name,
        home / ".npm-global" / "bin" / name,
        Path("/usr/local/bin") / name,
        Path("/opt/homebrew/bin") / name,
        *(d / "bin" / name for d in sorted(nvm.glob("*"), reverse=True)),
    ]
    if sys.platform == "win32":
        candidates += [c.with_name(c.name + ".exe") for c in candidates]
    return next((str(c) for c in candidates if c.is_file() and os.access(c, os.X_OK)), None)


def npm_argv(found: str, package: str, script: str) -> list[str]:
    path = Path(found)
    if sys.platform != "win32" or path.suffix.lower() == ".exe":
        return [found]
    js = path.parent / "node_modules" / package / script
    node = shutil.which("node")
    if js.is_file() and node:
        return [node, str(js)]
    cmd = path.with_suffix(".cmd")
    if cmd.is_file():
        return ["cmd.exe", "/d", "/s", "/c", str(cmd)]
    return [found]


class CliProvider(AgentProvider):
    exe = ""

    def __init__(self, *, home_dir: str) -> None:
        self._home_dir = home_dir
        self._probe_cache: Optional[tuple[float, ProviderStatus]] = None

    @abstractmethod
    def command(self) -> Optional[list[str]]: ...

    def spawn_env(self) -> dict:
        return base_spawn_env()

    def logged_in(self) -> Optional[bool]:
        return None

    def _resolve_home(self) -> str:
        os.makedirs(self._home_dir, exist_ok=True)
        return self._home_dir

    def _argv(self) -> list[str]:
        argv = self.command()
        if not argv:
            raise RuntimeError(f"{self.exe} executable not found")
        return argv

    async def probe(self) -> ProviderStatus:
        now = time.monotonic()
        if self._probe_cache is None or now - self._probe_cache[0] >= PROBE_CACHE_S:
            self._probe_cache = (now, await self._check())
        return self._probe_cache[1]

    async def _check(self) -> ProviderStatus:
        argv = self.command()
        if not argv:
            return ProviderStatus(available=False, detail=f"{self.exe} executable not found")
        try:
            _, out, _ = await run_command([*argv, "--version"], timeout=VERSION_TIMEOUT_S, env=self.spawn_env())
        except (OSError, asyncio.TimeoutError) as e:
            return ProviderStatus(available=False, detail=f"version check failed: {e}")
        return ProviderStatus(available=True, version=out.decode("utf-8", "replace").strip(),
                              logged_in=self.logged_in())

    async def stop(self, handle: TurnHandle) -> None:
        await kill_process_tree(handle)
