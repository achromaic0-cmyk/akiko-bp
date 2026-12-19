# 長輩血壓管理系統（Apple Watch 風格 + LINE Bot + Cloud Run）

極簡人工輸入、系統自動記錄時間、LINE Bot 即時通知與每日彙整、一鍵匯出報表。

---

## 專案目錄結構

```text
akiko_bloodpressure/
├── app/
│   ├── __init__.py
│   ├── bp_utils.py       # 血壓分級 (🟢/🟠/🔴)、時段判定 (早上/下午/晚上)、台灣時區
│   ├── line_bot.py       # LINE Messaging API 推播（單筆 Flex 卡片、每日日報）
│   ├── main.py           # FastAPI 應用程式與 API 端點
│   ├── models.py         # Pydantic 資料驗證模型
│   └── storage.py        # Firestore 與本機 JSON 模擬儲存層（自動切換防呆）
├── static/
│   ├── index.html        # Apple Watch 風格響應式前端頁面
│   ├── styles.css        # 深淺色高對比樣式與 SVG 圓環動畫
│   └── app.js            # 3 碼自動跳格、趨勢折線圖、UTF-8 BOM CSV 匯出
├── .env.example          # 環境變數範本
├── .gitignore
├── Dockerfile            # Cloud Run 部署用容器設定
└── requirements.txt
```

---

## 一、本機啟動與測試（含未接 Firestore 防呆）

當本機未設定 `GOOGLE_CLOUD_PROJECT` 或 `GOOGLE_APPLICATION_CREDENTIALS` 時，系統會**自動降級為本機 JSON 模擬資料庫**（`local_records.json`）；未設定 LINE Token 時也會自動進入 Dry-Run 模式（僅於終端機印出推播內容），讓您零門檻在本機完成完整測試。

### 1. 建立虛擬環境並安裝套件

**Windows (PowerShell)：**
```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
```

**macOS / Linux：**
```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
```

### 2. 建立環境變數檔（選用）

```powershell
Copy-Item .env.example .env
```
若要測試真實 LINE 推播，請在 `.env` 填入 `LINE_CHANNEL_ACCESS_TOKEN` 與 `LINE_TARGET_ID`。

### 3. 啟動本機伺服器

```powershell
uvicorn app.main:app --reload --port 8080
```

啟動後開啟瀏覽器前往：**http://localhost:8080**

### 4. API 測試指令參考

- **健康檢查**：`GET http://localhost:8080/health`
- **新增一筆紀錄**：
  ```bash
  curl -X POST http://localhost:8080/api/records \
    -H "Content-Type: application/json" \
    -d '{"member":"爸爸","sys":126,"dia":82,"pulse":74}'
  ```
- **查詢紀錄**：
  `GET http://localhost:8080/api/records?member=爸爸`
- **手動觸發每日彙整**：
  ```bash
  curl -X POST http://localhost:8080/api/daily-summary \
    -H "Content-Type: application/json" \
    -H "X-Scheduler-Secret: change-me-to-a-strong-random-secret"
  ```
- **取得 LINE `userId` / `groupId`**：
  將 LINE Developers 後台的 Webhook URL 指向 `https://<你的網域>/webhook`，對機器人或將機器人邀進家庭群組後傳送任意訊息，即可在伺服器 Log（或 Cloud Run Logs）看到 `userId` / `groupId`。

---

## 二、Google Cloud 部署完整指令清單

請先確認已安裝 [Google Cloud CLI (`gcloud`)](https://cloud.google.com/sdk/docs/install) 並完成登入與專案設定：

```bash
export PROJECT_ID="your-gcp-project-id"
export REGION="asia-east1"
export SERVICE_NAME="elder-bp-manager"

gcloud auth login
gcloud config set project $PROJECT_ID
```

### 1. 啟用所需 GCP API

```bash
gcloud services enable \
  run.googleapis.com \
  firestore.googleapis.com \
  cloudscheduler.googleapis.com \
  cloudbuild.googleapis.com \
  artifactregistry.googleapis.com
```

### 2. 建立 Firestore 資料庫（Native 模式）

> 若該專案尚未建立預設 Firestore 資料庫，請執行以下指令（區域選用台灣 `asia-east1`）：

```bash
gcloud firestore databases create \
  --location=$REGION \
  --type=firestore-native
```

### 3. 設定環境變數並部署至 Cloud Run

請先將 `LINE_CHANNEL_ACCESS_TOKEN`、`LINE_TARGET_ID` 與 `SCHEDULER_SECRET` 換成您的實際值：

```bash
export LINE_CHANNEL_ACCESS_TOKEN="你的LINE_CHANNEL_ACCESS_TOKEN"
export LINE_TARGET_ID="你的LINE_USER_ID或GROUP_ID"
export SCHEDULER_SECRET="請改成一組強隨機密鑰例如openssl_rand_hex_24"

gcloud run deploy $SERVICE_NAME \
  --source . \
  --region $REGION \
  --platform managed \
  --allow-unauthenticated \
  --set-env-vars "TZ=Asia/Taipei,STORAGE_MODE=firestore,GOOGLE_CLOUD_PROJECT=${PROJECT_ID},FIRESTORE_COLLECTION=blood_pressure_records,LINE_CHANNEL_ACCESS_TOKEN=${LINE_CHANNEL_ACCESS_TOKEN},LINE_TARGET_ID=${LINE_TARGET_ID},SCHEDULER_SECRET=${SCHEDULER_SECRET}"
```

部署完成後，終端機會顯示服務網址（`Service URL`），例如：`https://elder-bp-manager-xxxxx-de.a.run.app`。
請將此網址加上 `/webhook` 貼到 LINE Developers Console 的 Webhook URL 並開啟 **Use webhook**。

### 4. 建立 Cloud Scheduler（每天台灣時間 21:00 自動彙整推播）

取得 Cloud Run 服務網址：

```bash
export SERVICE_URL=$(gcloud run services describe $SERVICE_NAME --region $REGION --format='value(status.url)')
```

建立每天 `21:00`（`Asia/Taipei`）觸發 `/api/daily-summary` 的排程工作（使用 `X-Scheduler-Secret` Header 保護）：

```bash
gcloud scheduler jobs create http elder-bp-daily-summary \
  --location=$REGION \
  --schedule="0 21 * * *" \
  --time-zone="Asia/Taipei" \
  --uri="${SERVICE_URL}/api/daily-summary" \
  --http-method=POST \
  --headers="Content-Type=application/json,X-Scheduler-Secret=${SCHEDULER_SECRET}" \
  --message-body="{}"
```

> **進階（選用）**：若想額外搭配 OIDC 驗證，可在 Cloud Run 部署時加上 `SCHEDULER_ALLOW_OIDC=true`，並在 `gcloud scheduler jobs create http` 加上 `--oidc-service-account-email=<你的服務帳戶>`。

### 5. 立即手動測試排程是否正常

```bash
gcloud scheduler jobs run elder-bp-daily-summary --location=$REGION
```
