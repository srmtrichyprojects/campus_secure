import os
from typing import Generator
from sqlalchemy import create_engine
from sqlalchemy.orm import declarative_base, sessionmaker, Session
from sqlalchemy.pool import NullPool
from app.core.config import settings

# Normalize postgres:// to postgresql:// for SQLAlchemy 2.0 compatibility
db_url = settings.DATABASE_URL
if db_url.startswith("postgres://"):
    db_url = db_url.replace("postgres://", "postgresql://", 1)

# Supabase managed Postgres requires TLS (sslmode=require)
if ("supabase.co" in db_url or "pooler.supabase.com" in db_url) and "sslmode=" not in db_url:
    separator = "&" if "?" in db_url else "?"
    db_url = f"{db_url}{separator}sslmode=require"

# If running SQLite in test/dev, enable check_same_thread=False
connect_args = {}
if db_url.startswith("sqlite"):
    connect_args = {"check_same_thread": False}

fallback_db_path = (
    "/tmp/campus_secure_dev.db"
    if os.environ.get("VERCEL")
    else os.path.abspath(os.path.join(os.path.dirname(__file__), "../../../campus_secure_dev.db"))
)
fallback_url = f"sqlite:///{fallback_db_path}"

engine = None
if db_url.startswith("postgresql"):
    try:
        pg_kwargs = (
            {"poolclass": NullPool}
            if os.environ.get("VERCEL")
            else {"pool_size": 5, "max_overflow": 5}
        )
        temp_engine = create_engine(
            db_url,
            connect_args=connect_args,
            pool_pre_ping=True,
            **pg_kwargs,
        )
        with temp_engine.connect() as conn:
            pass
        engine = temp_engine
    except Exception as e:
        print(f"[Database] PostgreSQL at '{db_url}' is unreachable: {e}")
        print(f"[Database] Falling back to SQLite database at '{fallback_url}' for local development & testing.")
        engine = create_engine(
            fallback_url,
            connect_args={"check_same_thread": False},
            pool_pre_ping=True,
        )
else:
    engine = create_engine(
        db_url,
        connect_args=connect_args,
        pool_pre_ping=True,
    )

SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
Base = declarative_base()


def get_db() -> Generator[Session, None, None]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
