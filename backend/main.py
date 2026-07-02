from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from routers.upload import router as upload_router
from routers.webhooks import router as webhooks_router

app = FastAPI()

# LOCAL DEVELOPMENT ONLY.
# allow_origins=["*"] permits any origin (including the local Chrome extension)
# to call these unauthenticated endpoints. Do NOT use this in any deployed or
# shared environment — lock origins down and add auth before then.
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(upload_router)
app.include_router(webhooks_router)


@app.get("/health")
async def health():
    return {"status": "healthy"}