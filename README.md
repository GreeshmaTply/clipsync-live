# ClipSync-Live

**AI Video Lecture Analyzer & Multi-Language Study Assistant**

![Python](https://img.shields.io/badge/Python-3.10%2B-059669?style=flat-square&logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-Backend-059669?style=flat-square&logo=fastapi&logoColor=white)
![Gemini](https://img.shields.io/badge/Google%20Gemini-3.5%20Flash%20Lite-ea580c?style=flat-square&logo=googlegemini&logoColor=white)
![License](https://img.shields.io/badge/Dependencies-Pure%20Python-0f172a?style=flat-square)

---

## Overview

**ClipSync-Live** transforms YouTube lectures, tutorials, and Shorts into real-time, structured, timestamped study notes—without downloading video files or relying on heavy media tooling (**no FFmpeg, OpenCV, or yt-dlp**). It fetches video captions directly, streams organized notes via Server-Sent Events (SSE), synchronizes every `[MM:SS]` timestamp with the embedded YouTube player, and provides multilingual Q&A and instant revision quizzes.

---

## Key Features

- **Real-Time Streaming Notes (SSE):** Streams structured `[MM:SS] Topic` sections, concise bullet points, code blocks, and formulas live via Server-Sent Events (`/api/analyze-stream`).
- **8+ Language Support:** Generate study notes and quizzes in **English**, **Romanized Telugu**, **Bilingual (English + Romanized Telugu)**, **Hindi**, **Hinglish**, **Tamil**, **Kannada**, or **Malayalam**.
- **Interactive `[MM:SS]` Click-to-Seek:** Every timestamp in Live Notes, Chat responses, and Quiz explanations renders as a clickable pill that immediately seeks and plays the embedded YouTube IFrame Player.
- **Contextual "Chat with Video" Q&A:** Ask follow-up questions in any language (`/api/chat`) and receive answers grounded strictly in the stored transcript with clickable `[MM:SS]` citations.
- **Auto-Quiz & Markdown Export:** Generate 5 interactive multiple-choice revision questions (`/api/quiz`) with instant green/red feedback and explanations, plus one-click `.md` export of your notes.
- **Light-Mode Pearl & Mint-Emerald Liquid Glass UI:** Frosted translucent glass surfaces (`backdrop-filter: blur(20px)`), sage-mint and peach-coral ambient glows, and high-contrast slate typography.

---

## Tech Stack

| Layer | Technology |
| :--- | :--- |
| **Backend** | Python, FastAPI, Uvicorn |
| **AI & LLM** | Google Gemini API (`google-genai`, `gemini-3.5-flash-lite` via AI Studio) |
| **Transcripts** | `youtube-transcript-api` |
| **Configuration** | `python-dotenv` |
| **Frontend** | HTML5, CSS3 (Liquid Glass), Vanilla JavaScript |
| **Video Sync** | YouTube IFrame Player API |

---

## Project Structure

```text
clipsync-live/
├── main.py               # FastAPI server, SSE streaming, transcript store, chat & quiz APIs
├── requirements.txt      # Pure-Python dependencies (5 packages)
├── .gitignore            # Excludes venv/, .env, and __pycache__/
├── .env                  # Local environment template (GEMINI_API_KEY & GEMINI_MODEL)
├── README.md             # Project documentation
└── static/
    ├── index.html        # Two-column Liquid Glass UI shell
    ├── styles.css        # Pearl & Mint-Emerald Liquid Glass styling
    └── app.js            # SSE decoder, YouTube IFrame sync, Chat, Quiz & .md export
```

---

## Local Setup & Run Instructions (Windows PowerShell)

1. **Clone the repository**

   ```powershell
   git clone https://github.com/GreeshmaTply/clipsync-live.git
   cd clipsync-live
   ```

2. **Create & activate a virtual environment**

   ```powershell
   python -m venv venv
   .\venv\Scripts\Activate.ps1
   ```

3. **Install dependencies**

   ```powershell
   pip install -r requirements.txt
   ```

4. **Configure `.env`**

   Create or edit `.env` in the project root with your Google AI Studio API key:

   ```env
   GEMINI_API_KEY=PASTE_YOUR_GEMINI_API_KEY_HERE
   GEMINI_MODEL=gemini-3.5-flash-lite
   ```

5. **Run the server**

   ```powershell
   .\venv\Scripts\python.exe -m uvicorn main:app --reload --port 8080
   ```

6. **Open in browser**

   Visit '[http://127.0.0.1:8080](http://127.0.0.1:8080)', paste a YouTube URL (`watch?v=`, `youtu.be/`, or `/shorts/`), choose your language, and click **Analyze Video**.
