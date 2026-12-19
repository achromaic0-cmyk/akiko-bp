from typing import Optional
from pydantic import BaseModel, Field, field_validator


class RecordCreate(BaseModel):
    member: str = Field(..., min_length=1, max_length=20, description="長輩對象名稱")
    sys: int = Field(..., ge=40, le=300, description="收縮壓 (SYS)")
    dia: int = Field(..., ge=20, le=200, description="舒張壓 (DIA)")
    pulse: int = Field(..., ge=20, le=250, description="脈搏 (PULSE)")
    recorded_at: Optional[str] = Field(
        default=None,
        description="補登過去資料的時間（格式 YYYY-MM-DDTHH:MM 或 ISO 8601，留空則自動記錄當下時間）",
    )

    @field_validator("member")
    @classmethod
    def strip_member(cls, v: str) -> str:
        cleaned = v.strip()
        if not cleaned:
            raise ValueError("對象名稱不可為空白")
        return cleaned


class RecordOut(BaseModel):
    id: str
    member: str
    sys: int
    dia: int
    pulse: int
    timestamp: str
    display_time: str
    period: str
    status: str
    status_level: str
    emoji: str


class DailySummaryRequest(BaseModel):
    member: Optional[str] = None
    date: Optional[str] = Field(default=None, description="YYYY-MM-DD (預設為台灣時間今日)")


class MemberCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=20, description="長輩對象名稱")

    @field_validator("name")
    @classmethod
    def strip_name(cls, v: str) -> str:
        cleaned = v.strip()
        if not cleaned:
            raise ValueError("對象名稱不可為空白")
        return cleaned
