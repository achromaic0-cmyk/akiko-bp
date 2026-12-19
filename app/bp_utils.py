from datetime import datetime
from zoneinfo import ZoneInfo

TAIPEI_TZ = ZoneInfo("Asia/Taipei")


def now_taipei() -> datetime:
    return datetime.now(TAIPEI_TZ)


def classify_bp(sys: int, dia: int) -> tuple[str, str, str]:
    """阿秋個人化血壓分級，回傳 (狀態文字, 狀態等級, 狀態 Emoji)"""
    if sys < 100 or dia < 55:
        return ("血壓偏低", "low", "🔵")
    if sys >= 130 or dia >= 80:
        return ("血壓偏高", "high", "🔴")
    if sys >= 120:
        return ("略為偏高", "elevated", "🟠")
    return ("血壓正常", "normal", "🟢")


def classify_pulse(pulse: int) -> tuple[str, str, str]:
    """阿秋個人化脈搏分級，回傳 (狀態文字, 狀態等級, 狀態 Emoji)"""
    if pulse < 50:
        return ("脈搏不正常(過慢)", "high", "🔴")
    if pulse < 55:
        return ("脈搏須注意(偏慢)", "elevated", "🟠")
    if pulse < 60:
        return ("脈搏偏低", "low", "🔵")
    if pulse <= 75:
        return ("脈搏正常", "normal", "🟢")
    if pulse < 85:
        return ("脈搏偏快", "elevated", "🟠")
    if pulse < 100:
        return ("脈搏須注意(偏快)", "elevated", "🟠")
    return ("脈搏不正常(過快)", "high", "🔴")


def classify_period(dt: datetime) -> str:
    """依台灣時間判斷量測時段：早上 / 下午 / 晚上"""
    hour = dt.astimezone(TAIPEI_TZ).hour
    if 4 <= hour < 12:
        return "早上"
    if 12 <= hour < 18:
        return "下午"
    return "晚上"


def format_display_time(dt: datetime) -> str:
    local_dt = dt.astimezone(TAIPEI_TZ)
    return local_dt.strftime("%Y/%m/%d %H:%M")
