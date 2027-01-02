"""Run one Uvicorn process; report readiness only after lifespan and socket bind."""
from __future__ import annotations

from contextlib import contextmanager
import json
import os
from pathlib import Path
import signal
import sys

from dotenv import load_dotenv
import uvicorn

from .config import get_server_settings


def log(record):
    print(json.dumps(record, ensure_ascii=False, separators=(",", ":")), file=sys.stderr, flush=True)


class ReadyServer(uvicorn.Server):
    def __init__(self, config, settings):
        super().__init__(config)
        self.settings = settings

    async def startup(self, sockets=None):
        try:
            await super().startup(sockets)
        except (SystemExit, OSError):
            print("服务监听失败，请检查端口是否被占用以及主机配置", file=sys.stderr, flush=True)
            raise
        if not self.started:
            return
        address = self.servers[0].sockets[0].getsockname()
        host, port = address[0], address[1]
        log({"event": "started", "runtime": "python", "agent": "langgraph",
             "mode": "model" if self.settings.api_key else "template",
             "tutorModel": self.settings.tutor_model,
             "judgeModel": self.settings.judge_model})
        payload = json.dumps({"port": port, "host": host}, separators=(",", ":"))
        nonce = os.environ.get("LEXIGUIDE_READY_NONCE")
        if nonce:
            print(f"LEXIGUIDE_READY:{nonce}:{payload}", flush=True)
        else:
            print(f"LexiGuide 已启动：http://localhost:{port}", flush=True)

    @contextmanager
    def capture_signals(self):
        # Uvicorn normally re-raises handled signals after cleanup. The supervisor
        # needs a successful exit code after a completed graceful shutdown.
        handlers = {sig: signal.signal(sig, self.handle_exit) for sig in (signal.SIGINT, signal.SIGTERM)}
        try:
            yield
        finally:
            for sig, handler in handlers.items():
                signal.signal(sig, handler)


def main() -> int:
    load_dotenv(Path.cwd() / ".env", override=False)
    try:
        settings = get_server_settings()
        from .app import create_app
        evaluation = (settings.mode == "development" and settings.host == "127.0.0.1"
                      and os.environ.get("LEXIGUIDE_EVALUATION") == "1")
        limits = {"ip": 10000, "global": 10000, "create": 1000, "session": 1000} if evaluation else None
        app = create_app(settings, log=log, limits=limits)
        config = uvicorn.Config(app, host=settings.host, port=settings.port, workers=1,
                                access_log=False, proxy_headers=False,
                                timeout_graceful_shutdown=8)
        server = ReadyServer(config, settings)
        server.run()
        return 0 if server.started else 1
    except (ValueError, RuntimeError, OSError) as error:
        print(str(error), file=sys.stderr, flush=True)
        return 1
    except KeyboardInterrupt:
        return 0


if __name__ == "__main__":
    raise SystemExit(main())
