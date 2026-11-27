
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from app.core.config import settings
from app.core.logging import configure_logging
from app.api.routes import health, recruitment, operations, chatbot
from app.api.routes import vacancies, applications, candidates_hr, interviews, analytics, ai_tools, offers
from app.api.routes import notifications
from app.api.routes import support
from app.api.routes import auth
from app.api.routes import profile
from app.web.routes import router as web_router

configure_logging()

app = FastAPI(
    title=settings.app_name,
    version="0.1.0",
    description="Human-supervised hospital recruitment assistance API",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[settings.frontend_origin],
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
    allow_headers=["Authorization", "Content-Type"],
)

app.include_router(health.router, tags=["health"])

app.include_router(
    recruitment.router,
    prefix=settings.api_v1_prefix,
    tags=["recruitment"],
)

app.include_router(
    operations.router,
    prefix=settings.api_v1_prefix,
    tags=["chat-and-operations"],
)

app.include_router(
    chatbot.router,
    prefix=settings.api_v1_prefix,
    tags=["chatbot"],
)

app.include_router(
    vacancies.router,
    prefix=settings.api_v1_prefix,
    tags=["vacancies"],
)

app.include_router(
    applications.router,
    prefix=settings.api_v1_prefix,
    tags=["applications"],
)

app.include_router(
    candidates_hr.router,
    prefix=settings.api_v1_prefix,
    tags=["candidates-hr"],
)

app.include_router(
    interviews.router,
    prefix=settings.api_v1_prefix,
    tags=["interviews"],
)

app.include_router(
    analytics.router,
    prefix=settings.api_v1_prefix,
    tags=["analytics"],
)

app.include_router(
    ai_tools.router,
    prefix=settings.api_v1_prefix,
    tags=["ai-tools"],
)

app.include_router(
    offers.router,
    prefix=settings.api_v1_prefix,
    tags=["offers"],
)

app.include_router(
    notifications.router,
    prefix=settings.api_v1_prefix,
    tags=["notifications"],
)

app.include_router(
    support.router,
    prefix=settings.api_v1_prefix,
    tags=["support"],
)

app.include_router(
    auth.router,
    prefix=settings.api_v1_prefix,
    tags=["authentication"],
)

app.include_router(
    profile.router,
    prefix=settings.api_v1_prefix,
    tags=["profile"],
)

app.mount(
    "/static",
    StaticFiles(directory="app/web/static"),
    name="static",
)

app.include_router(web_router)
