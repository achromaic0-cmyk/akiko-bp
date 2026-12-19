import asyncio
import logging
import os
from collections import defaultdict
from datetime import datetime
from pathlib import Path
from typing import Any, Optional

from dotenv import load_dotenv
from fastapi import FastAPI, Header, HTTPException, Query, Request
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from app.bp_utils import (
    TAIPEI_TZ,
    classify_bp,
    classify_period,
    classify_pulse,
    format_display_time,
    now_taipei,
)
from app.line_bot import (
    build_daily_summary_message,
    build_single_record_message,
    push_line_messages,
)
from app.models import DailySummaryRequest, MemberCreate, RecordCreate
from app.storage import create_storage

load_dotenv()

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger("bp.api")

BASE_DIR = Path(__file__).resolve().parent.parent
STATIC_DIR = BASE_DIR / "static"

app = FastAPI(
    title="阿秋血壓觀測站 API",
    description="極簡人工輸入、系統自動記錄時間、即時雲端同步與長期趨勢觀察",
    version="1.0.0",
)


@app.middleware("http")
async def disable_browser_cache(request: Request, call_next):
    response = await call_next(request)
    response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate, max-age=0"
    return response


storage = create_storage()

app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")


@app.get("/", include_in_schema=False)
async def serve_index():
    return FileResponse(str(STATIC_DIR / "index.html"))


@app.get("/health")
async def health_check():
    return {
        "status": "ok",
        "storage_mode": storage.mode,
    }


@app.get("/api/members")
async def get_members():
    members = await asyncio.to_thread(storage.get_members)
    return {"members": members}


@app.post("/api/members")
async def add_member(payload: MemberCreate):
    members = await asyncio.to_thread(storage.add_member, payload.name)
    return {"members": members}


@app.delete("/api/members/{name}")
async def delete_member(name: str):
    members = await asyncio.to_thread(storage.delete_member, name)
    return {"members": members}


@app.get("/api/records")
async def get_records(
    member: Optional[str] = Query(default=None, description="長輩對象名稱"),
    limit: int = Query(default=50, ge=1, le=200),
):
    cleaned_member = member.strip() if member else None
    records = await asyncio.to_thread(storage.get_records, cleaned_member, limit)
    for rec in records:
        status_text, status_level, emoji = classify_bp(rec["sys"], rec["dia"])
        p_text, p_level, p_emoji = classify_pulse(rec["pulse"])
        rec["status"] = status_text
        rec["status_level"] = status_level
        rec["emoji"] = emoji
        rec["pulse_status"] = p_text
        rec["pulse_level"] = p_level
        rec["pulse_emoji"] = p_emoji
    return {
        "member": cleaned_member,
        "count": len(records),
        "storage_mode": storage.mode,
        "records": records,
    }


@app.post("/api/records")
async def create_record(payload: RecordCreate):
    is_backfill = bool(payload.recorded_at and payload.recorded_at.strip())
    if is_backfill:
        try:
            parsed_dt = datetime.fromisoformat(payload.recorded_at.strip())
            if parsed_dt.tzinfo is None:
                record_dt = parsed_dt.replace(tzinfo=TAIPEI_TZ)
            else:
                record_dt = parsed_dt.astimezone(TAIPEI_TZ)
        except ValueError:
            raise HTTPException(status_code=400, detail="補登時間格式不正確，請重新選擇日期與時間")
    else:
        record_dt = now_taipei()

    status_text, status_level, emoji = classify_bp(payload.sys, payload.dia)
    p_text, p_level, p_emoji = classify_pulse(payload.pulse)
    period = classify_period(record_dt)

    record_data = {
        "member": payload.member,
        "sys": payload.sys,
        "dia": payload.dia,
        "pulse": payload.pulse,
        "timestamp": record_dt.isoformat(),
        "display_time": format_display_time(record_dt),
        "date_key": record_dt.strftime("%Y-%m-%d"),
        "period": period,
        "status": status_text,
        "status_level": status_level,
        "emoji": emoji,
        "pulse_status": p_text,
        "pulse_level": p_level,
        "pulse_emoji": p_emoji,
    }

    saved = await asyncio.to_thread(storage.add_record, record_data)
    await asyncio.to_thread(storage.add_member, payload.member)
    if is_backfill:
        line_result = {"sent": False, "reason": "Backfill record (LINE notification skipped)"}
    else:
        line_messages = build_single_record_message(saved)
        line_result = await push_line_messages(line_messages)

    return {
        "record": saved,
        "line": line_result,
    }


@app.delete("/api/records/{record_id}")
async def delete_record(record_id: str):
    deleted = await asyncio.to_thread(storage.delete_record, record_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="找不到該筆紀錄")
    return {"status": "ok", "deleted_id": record_id}


def _verify_scheduler_auth(
    x_scheduler_secret: Optional[str],
    authorization: Optional[str],
) -> None:
    configured_secret = os.getenv("SCHEDULER_SECRET", "").strip()
    if configured_secret == "change-me-to-a-strong-random-secret":
        configured_secret = ""

    # 若設定了 SCHEDULER_SECRET，優先檢查 X-Scheduler-Secret Header
    if configured_secret:
        if x_scheduler_secret == configured_secret:
            return
        # 若啟用 Cloud Run OIDC 模式（由 Cloud Run IAM 驗證 Bearer Token）
        if (
            os.getenv("SCHEDULER_ALLOW_OIDC", "false").lower() == "true"
            and authorization
            and authorization.startswith("Bearer ")
        ):
            return
        raise HTTPException(status_code=401, detail="Unauthorized scheduler request")


@app.post("/api/daily-summary")
async def daily_summary(
    body: Optional[DailySummaryRequest] = None,
    x_scheduler_secret: Optional[str] = Header(default=None, alias="X-Scheduler-Secret"),
    authorization: Optional[str] = Header(default=None, alias="Authorization"),
):
    _verify_scheduler_auth(x_scheduler_secret, authorization)

    target_date = (body.date if body and body.date else None) or now_taipei().strftime("%Y-%m-%d")
    target_member = body.member.strip() if body and body.member else None

    records = await asyncio.to_thread(storage.get_records_by_date, target_date, target_member)

    grouped: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for rec in records:
        grouped[rec["member"]].append(rec)

    summaries: list[dict[str, Any]] = []
    for member_name, items in grouped.items():
        count = len(items)
        avg_sys = round(sum(i["sys"] for i in items) / count)
        avg_dia = round(sum(i["dia"] for i in items) / count)
        avg_pulse = round(sum(i["pulse"] for i in items) / count)
        max_item = max(items, key=lambda i: (i["sys"], i["dia"]))
        status_text, status_level, emoji = classify_bp(avg_sys, avg_dia)

        summaries.append(
            {
                "member": member_name,
                "count": count,
                "avg_sys": avg_sys,
                "avg_dia": avg_dia,
                "avg_pulse": avg_pulse,
                "max_sys": max_item["sys"],
                "max_dia": max_item["dia"],
                "status": status_text,
                "status_level": status_level,
                "emoji": emoji,
            }
        )

    line_messages = build_daily_summary_message(target_date, summaries)
    line_result = await push_line_messages(line_messages)

    return {
        "date": target_date,
        "summaries": summaries,
        "line": line_result,
    }


@app.post("/webhook")
async def line_webhook(request: Request):
    """接收 LINE Webhook 事件並印出 userId / groupId / roomId 方便設定"""
    try:
        payload = await request.json()
    except Exception:
        payload = {}

    events = payload.get("events", [])
    captured_ids: list[dict[str, Any]] = []

    for event in events:
        source = event.get("source", {})
        info = {
            "event_type": event.get("type"),
            "source_type": source.get("type"),
            "userId": source.get("userId"),
            "groupId": source.get("groupId"),
            "roomId": source.get("roomId"),
        }
        captured_ids.append(info)
        logger.info(
            "📩 [LINE Webhook] source_type=%s | userId=%s | groupId=%s | roomId=%s",
            info["source_type"],
            info["userId"],
            info["groupId"],
            info["roomId"],
        )

    return {
        "status": "ok",
        "captured_ids": captured_ids,
    }
