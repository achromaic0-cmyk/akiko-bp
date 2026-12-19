import json
import logging
import os
import threading
import uuid
from datetime import datetime
from pathlib import Path
from typing import Optional

from app.bp_utils import TAIPEI_TZ, format_display_time

logger = logging.getLogger("bp.storage")


class BaseStorage:
    mode: str = "base"

    def add_record(self, data: dict) -> dict:
        raise NotImplementedError

    def get_records(self, member: Optional[str] = None, limit: int = 50) -> list[dict]:
        raise NotImplementedError

    def get_records_by_date(self, date_str: str, member: Optional[str] = None) -> list[dict]:
        raise NotImplementedError

    def delete_record(self, record_id: str) -> bool:
        raise NotImplementedError

    def get_members(self) -> list[str]:
        raise NotImplementedError

    def add_member(self, name: str) -> list[str]:
        raise NotImplementedError

    def delete_member(self, name: str) -> list[str]:
        raise NotImplementedError


class LocalJsonStorage(BaseStorage):
    """本機 JSON 模擬資料庫（未連接 Firestore 時自動啟用）"""

    mode = "local"

    def __init__(self, file_path: str = "local_records.json"):
        self.path = Path(file_path)
        self.members_path = self.path.with_name("local_members.json")
        self._lock = threading.Lock()
        if not self.path.exists():
            self._write_all([])

    def _read_all(self) -> list[dict]:
        if not self.path.exists():
            return []
        try:
            raw = self.path.read_text(encoding="utf-8")
            data = json.loads(raw)
            return data if isinstance(data, list) else []
        except Exception as exc:
            logger.warning("讀取本機 JSON 失敗，回傳空陣列: %s", exc)
            return []

    def _write_all(self, records: list[dict]) -> None:
        self.path.write_text(
            json.dumps(records, ensure_ascii=False, indent=2),
            encoding="utf-8",
        )

    def add_record(self, data: dict) -> dict:
        record = {
            "id": str(uuid.uuid4())[:12],
            **data,
        }
        with self._lock:
            records = self._read_all()
            records.append(record)
            self._write_all(records)
        return record

    def get_records(self, member: Optional[str] = None, limit: int = 50) -> list[dict]:
        with self._lock:
            records = self._read_all()
        if member:
            records = [r for r in records if r.get("member") == member]
        records.sort(key=lambda r: r.get("timestamp", ""), reverse=True)
        return records[:limit]

    def get_records_by_date(self, date_str: str, member: Optional[str] = None) -> list[dict]:
        with self._lock:
            records = self._read_all()
        matched = [
            r
            for r in records
            if r.get("date_key") == date_str and (not member or r.get("member") == member)
        ]
        matched.sort(key=lambda r: r.get("timestamp", ""))
        return matched

    def delete_record(self, record_id: str) -> bool:
        with self._lock:
            records = self._read_all()
            filtered = [r for r in records if r.get("id") != record_id]
            if len(filtered) == len(records):
                return False
            self._write_all(filtered)
        return True

    def get_members(self) -> list[str]:
        with self._lock:
            if self.members_path.exists():
                try:
                    data = json.loads(self.members_path.read_text(encoding="utf-8"))
                    if isinstance(data, list):
                        return [str(m) for m in data if str(m).strip()]
                except Exception:
                    pass
            records = self._read_all()
            discovered: list[str] = []
            for r in records:
                m = str(r.get("member", "")).strip()
                if m and m not in discovered:
                    discovered.append(m)
            return discovered

    def add_member(self, name: str) -> list[str]:
        cleaned = name.strip()
        if not cleaned:
            return self.get_members()
        members = self.get_members()
        if cleaned not in members:
            members.append(cleaned)
            with self._lock:
                self.members_path.write_text(
                    json.dumps(members, ensure_ascii=False, indent=2),
                    encoding="utf-8",
                )
        return members

    def delete_member(self, name: str) -> list[str]:
        cleaned = name.strip()
        members = [m for m in self.get_members() if m != cleaned]
        with self._lock:
            self.members_path.write_text(
                json.dumps(members, ensure_ascii=False, indent=2),
                encoding="utf-8",
            )
        return members


class FirestoreStorage(BaseStorage):
    """Google Cloud Firestore 儲存實作"""

    mode = "firestore"

    def __init__(self, project_id: Optional[str], collection_name: str):
        from google.cloud import firestore

        self.firestore = firestore
        self.client = firestore.Client(project=project_id or None)
        self.collection = self.client.collection(collection_name)
        self.meta_doc = self.client.collection("blood_pressure_meta").document("members")

    @staticmethod
    def _normalize_doc(doc_id: str, raw: dict) -> dict:
        ts = raw.get("timestamp")
        if isinstance(ts, datetime):
            dt = ts.astimezone(TAIPEI_TZ)
            ts_iso = dt.isoformat()
            display_time = raw.get("display_time") or format_display_time(dt)
            date_key = raw.get("date_key") or dt.strftime("%Y-%m-%d")
        else:
            ts_iso = str(ts or "")
            display_time = raw.get("display_time") or ts_iso[:16].replace("T", " ")
            date_key = raw.get("date_key") or ts_iso[:10]

        return {
            "id": doc_id,
            "member": raw.get("member", ""),
            "sys": int(raw.get("sys", 0)),
            "dia": int(raw.get("dia", 0)),
            "pulse": int(raw.get("pulse", 0)),
            "timestamp": ts_iso,
            "display_time": display_time,
            "date_key": date_key,
            "period": raw.get("period", ""),
            "status": raw.get("status", ""),
            "status_level": raw.get("status_level", "normal"),
            "emoji": raw.get("emoji", "🟢"),
        }

    def add_record(self, data: dict) -> dict:
        doc_ref = self.collection.document()
        dt = datetime.fromisoformat(data["timestamp"])
        payload = {
            **data,
            "timestamp": dt,
        }
        doc_ref.set(payload)
        return {
            "id": doc_ref.id,
            **data,
        }

    def get_records(self, member: Optional[str] = None, limit: int = 50) -> list[dict]:
        # 使用單一欄位排序並在應用層過濾 member，避免初次部署時需要額外建立複合索引
        fetch_limit = max(limit * 4, 200) if member else limit
        query = self.collection.order_by(
            "timestamp", direction=self.firestore.Query.DESCENDING
        ).limit(fetch_limit)
        docs = query.stream()
        results: list[dict] = []
        for doc in docs:
            item = self._normalize_doc(doc.id, doc.to_dict() or {})
            if member and item["member"] != member:
                continue
            results.append(item)
            if len(results) >= limit:
                break
        return results

    def get_records_by_date(self, date_str: str, member: Optional[str] = None) -> list[dict]:
        query = self.collection.where("date_key", "==", date_str)
        docs = query.stream()
        results: list[dict] = []
        for doc in docs:
            item = self._normalize_doc(doc.id, doc.to_dict() or {})
            if member and item["member"] != member:
                continue
            results.append(item)
        results.sort(key=lambda r: r.get("timestamp", ""))
        return results

    def delete_record(self, record_id: str) -> bool:
        doc_ref = self.collection.document(record_id)
        snap = doc_ref.get()
        if not snap.exists:
            return False
        doc_ref.delete()
        return True

    def get_members(self) -> list[str]:
        snap = self.meta_doc.get()
        if snap.exists:
            data = snap.to_dict() or {}
            raw = data.get("members", [])
            if isinstance(raw, list):
                return [str(m) for m in raw if str(m).strip()]

        # 首次建立清單時，從既有的血壓紀錄自動探索已存在之對象名稱
        discovered: list[str] = []
        for rec in self.get_records(limit=200):
            m = str(rec.get("member", "")).strip()
            if m and m not in discovered:
                discovered.append(m)
        if discovered:
            self.meta_doc.set({"members": discovered})
        return discovered

    def add_member(self, name: str) -> list[str]:
        cleaned = name.strip()
        if not cleaned:
            return self.get_members()
        members = self.get_members()
        if cleaned not in members:
            members.append(cleaned)
            self.meta_doc.set({"members": members})
        return members

    def delete_member(self, name: str) -> list[str]:
        cleaned = name.strip()
        members = [m for m in self.get_members() if m != cleaned]
        self.meta_doc.set({"members": members})
        return members


def create_storage() -> BaseStorage:
    mode = os.getenv("STORAGE_MODE", "auto").strip().lower()
    local_path = os.getenv("LOCAL_DB_PATH", "local_records.json").strip()
    collection_name = os.getenv("FIRESTORE_COLLECTION", "blood_pressure_records").strip()
    project_id = os.getenv("GOOGLE_CLOUD_PROJECT", "").strip()

    if project_id == "your-gcp-project-id":
        project_id = ""

    if mode == "local":
        logger.info("STORAGE_MODE=local，使用本機 JSON 模擬資料庫: %s", local_path)
        return LocalJsonStorage(local_path)

    has_gcp_env = bool(
        project_id
        or os.getenv("GOOGLE_APPLICATION_CREDENTIALS")
        or os.getenv("K_SERVICE")  # Cloud Run 執行環境會自動注入 K_SERVICE
    )

    if mode == "auto" and not has_gcp_env:
        logger.info("未偵測到 GCP / Firestore 設定，自動切換為本機 JSON 模擬資料庫: %s", local_path)
        return LocalJsonStorage(local_path)

    try:
        storage = FirestoreStorage(project_id=project_id or None, collection_name=collection_name)
        logger.info("已連接 Google Cloud Firestore (collection=%s)", collection_name)
        return storage
    except Exception as exc:
        if mode == "firestore":
            raise
        logger.warning("Firestore 初始化失敗 (%s)，自動降級為本機 JSON 模擬資料庫: %s", exc, local_path)
        return LocalJsonStorage(local_path)
