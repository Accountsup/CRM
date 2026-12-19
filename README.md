# AMAN CRM

Complete multi-user Web CRM + Native Android Dialler Companion for small stockbroking and financial-services sales teams, designed to run on a local Wi-Fi network without paid subscriptions or cloud hosting.

## Project Structure

- `backend/` — Python FastAPI + SQLAlchemy + SQLite + WebSocket server
- `frontend/` — React + TypeScript + Vite + Tailwind CSS web application
- `android/` — Native Android Kotlin project (`com.amancrm.app`)
- `scripts/` — `start_aman_crm.bat` and `stop_aman_crm.bat` for one-click Windows launch

## Quick Start (Windows 10 / 11)

### 1. Backend Setup
```powershell
cd backend
python -m pip install -r requirements.txt
```

### 2. Frontend Setup
```powershell
cd frontend
npm install
```

### 3. Launch AMAN CRM
Double-click `scripts/start_aman_crm.bat`.
It will display your laptop's LAN IP (e.g. `192.168.1.10`), Web CRM URL (`http://192.168.1.10:5173`), and Android Server Address (`http://192.168.1.10:8000`).

On first visit to the Web CRM, you will be prompted to create the initial **Admin** account.

### 4. Android App Setup & APK Build
1. Open the `android/` folder in **Android Studio**.
2. Let Gradle sync.
3. Build APK: **Build > Build Bundle(s) / APK(s) > Build APK(s)**.
4. Install `app-debug.apk` on each staff member's Android phone.
5. Open **AMAN CRM** on the phone, enter the Laptop Server Address (e.g. `http://192.168.1.10:8000`), and log in with the staff credentials to pair the device.

## Important Notes & Limitations
- **LAN-only HTTP**: The default setup uses HTTP/WS on your trusted local Wi-Fi network. For internet/cloud deployment later, place the backend behind HTTPS/WSS (e.g., Nginx/Caddy) and set `DATABASE_URL` to PostgreSQL.
- **Android Dialler**: Uses `Intent.ACTION_DIAL` to open the native phone dialler with the customer's number. Staff confirm the call on the phone and manually log the call outcome and remarks in the CRM.
