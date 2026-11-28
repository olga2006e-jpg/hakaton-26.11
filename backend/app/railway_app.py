import os
from pathlib import Path
from fastapi import FastAPI
from starlette.staticfiles import StaticFiles
from starlette.exceptions import HTTPException

if os.getenv("MIGRATION_MODE", "false").lower() == "true":
    app = FastAPI()

    @app.get("/api/health")
    def health():
        return {"ok": True, "migration": True}

else:
    from .paymaster_sandbox import app

    class SPAFiles(StaticFiles):
        async def get_response(self, path, scope):
            try:
                return await super().get_response(path, scope)
            except HTTPException as exc:
                if (
                    exc.status_code == 404
                    and not Path(path).suffix
                    and path.split("/")[0] not in ("api", "media")
                ):
                    return await super().get_response("index.html", scope)
                raise

    for name in ("posters", "fonts"):
        directory = Path("/data") / name
        directory.mkdir(parents=True, exist_ok=True)
        app.mount(
            "/" + name,
            StaticFiles(directory=directory),
            name=name,
        )

    app.mount(
        "/",
        SPAFiles(directory="/app/frontend/dist", html=True),
        name="frontend",
    )
