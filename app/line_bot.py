import logging
import os
from typing import Any

import httpx

logger = logging.getLogger("bp.line")

LINE_PUSH_ENDPOINT = "https://api.line.me/v2/bot/message/push"

STATUS_COLORS = {
    "low": "#0A84FF",
    "normal": "#248A3D",
    "elevated": "#C97A00",
    "high": "#D70015",
}


def _get_line_config() -> tuple[str, str]:
    token = os.getenv("LINE_CHANNEL_ACCESS_TOKEN", "").strip()
    target_id = os.getenv("LINE_TARGET_ID", "").strip()
    if token.startswith("your-"):
        token = ""
    if target_id.startswith("your-"):
        target_id = ""
    return token, target_id


async def push_line_messages(messages: list[dict[str, Any]]) -> dict[str, Any]:
    token, target_id = _get_line_config()
    if not token or not target_id:
        logger.info("[LINE Dry-Run] 未設定 LINE_CHANNEL_ACCESS_TOKEN 或 LINE_TARGET_ID，略過推播。內容: %s", messages)
        return {
            "sent": False,
            "reason": "LINE credentials not configured (dry-run)",
        }

    headers = {
        "Authorization": f"Bearer {token}",
        "Content-Type": "application/json",
    }
    payload = {
        "to": target_id,
        "messages": messages,
    }

    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            resp = await client.post(LINE_PUSH_ENDPOINT, headers=headers, json=payload)
        if resp.status_code == 200:
            return {"sent": True, "status_code": 200}
        logger.error("LINE 推播失敗 (%s): %s", resp.status_code, resp.text)
        return {
            "sent": False,
            "status_code": resp.status_code,
            "reason": resp.text,
        }
    except Exception as exc:
        logger.error("LINE 推播例外錯誤: %s", exc)
        return {"sent": False, "reason": str(exc)}


def build_single_record_message(record: dict[str, Any]) -> list[dict[str, Any]]:
    color = STATUS_COLORS.get(record.get("status_level", "normal"), "#248A3D")
    emoji = record.get("emoji", "🟢")
    status = record.get("status", "血壓正常")
    member = record.get("member", "長輩")
    sys_val = record.get("sys", 0)
    dia_val = record.get("dia", 0)
    pulse_val = record.get("pulse", 0)
    period = record.get("period", "")
    display_time = record.get("display_time", "")

    alt_text = f"{emoji} {member} 血壓紀錄：{sys_val}/{dia_val} mmHg，脈搏 {pulse_val} ({status})"

    flex_bubble = {
        "type": "bubble",
        "size": "kilo",
        "header": {
            "type": "box",
            "layout": "vertical",
            "backgroundColor": color,
            "paddingAll": "14px",
            "contents": [
                {
                    "type": "text",
                    "text": f"{emoji} {member} 血壓紀錄",
                    "color": "#FFFFFF",
                    "weight": "bold",
                    "size": "lg",
                },
                {
                    "type": "text",
                    "text": f"{period} ・ {display_time}",
                    "color": "#FFFFFFCC",
                    "size": "xs",
                    "margin": "xs",
                },
            ],
        },
        "body": {
            "type": "box",
            "layout": "vertical",
            "spacing": "md",
            "contents": [
                {
                    "type": "box",
                    "layout": "horizontal",
                    "contents": [
                        {
                            "type": "box",
                            "layout": "vertical",
                            "flex": 1,
                            "contents": [
                                {"type": "text", "text": "收縮壓 SYS", "size": "xs", "color": "#8E8E93"},
                                {"type": "text", "text": f"{sys_val}", "size": "xxl", "weight": "bold", "color": "#1C1C1E"},
                            ],
                        },
                        {
                            "type": "box",
                            "layout": "vertical",
                            "flex": 1,
                            "contents": [
                                {"type": "text", "text": "舒張壓 DIA", "size": "xs", "color": "#8E8E93"},
                                {"type": "text", "text": f"{dia_val}", "size": "xxl", "weight": "bold", "color": "#1C1C1E"},
                            ],
                        },
                        {
                            "type": "box",
                            "layout": "vertical",
                            "flex": 1,
                            "contents": [
                                {"type": "text", "text": "脈搏 PULSE", "size": "xs", "color": "#8E8E93"},
                                {"type": "text", "text": f"{pulse_val}", "size": "xxl", "weight": "bold", "color": "#1C1C1E"},
                            ],
                        },
                    ],
                },
                {"type": "separator"},
                {
                    "type": "box",
                    "layout": "horizontal",
                    "contents": [
                        {"type": "text", "text": "狀態判定", "size": "sm", "color": "#8E8E93", "flex": 1},
                        {"type": "text", "text": f"{emoji} {status}", "size": "sm", "weight": "bold", "color": color, "align": "end", "flex": 2},
                    ],
                },
            ],
        },
    }

    return [
        {
            "type": "flex",
            "altText": alt_text,
            "contents": flex_bubble,
        }
    ]


def build_daily_summary_message(date_str: str, summaries: list[dict[str, Any]]) -> list[dict[str, Any]]:
    if not summaries:
        text = f"📊 今日血壓日報（{date_str}）\n\n今天尚無任何量測紀錄，記得提醒長輩量測血壓喔！"
        return [{"type": "text", "text": text}]

    lines = [f"📊 今日血壓日報（{date_str}）", ""]
    has_high = False

    for item in summaries:
        member = item["member"]
        count = item["count"]
        avg_sys = item["avg_sys"]
        avg_dia = item["avg_dia"]
        avg_pulse = item["avg_pulse"]
        max_sys = item["max_sys"]
        max_dia = item["max_dia"]
        emoji = item["emoji"]
        status = item["status"]
        if item["status_level"] == "high":
            has_high = True

        lines.append(f"👤 {member}（共 {count} 次量測）")
        lines.append(f"   • 平均血壓：{avg_sys}/{avg_dia} mmHg｜脈搏 {avg_pulse}")
        lines.append(f"   • 最高紀錄：{max_sys}/{max_dia} mmHg")
        lines.append(f"   • 整體評估：{emoji} {status}")
        lines.append("")

    if has_high:
        lines.append("💡 健康提醒：今日有偏高警示紀錄，請留意長輩是否按時服藥、多休息並持續追蹤。")
    else:
        lines.append("💡 健康提醒：今日血壓狀況整體穩定，請繼續保持規律作息與每日量測！")

    return [{"type": "text", "text": "\n".join(lines).strip()}]
