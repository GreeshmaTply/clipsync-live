"""ClipSync-Live FastAPI backend."""

from __future__ import annotations

import json
import os
import re
from pathlib import Path
from typing import Any, Iterator, Optional
from urllib.parse import parse_qs, urlparse

from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse, JSONResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from google import genai
from google.genai import types
from pydantic import BaseModel, Field, field_validator
from youtube_transcript_api import (
    AgeRestricted,
    CouldNotRetrieveTranscript,
    InvalidVideoId,
    NoTranscriptFound,
    TranscriptsDisabled,
    VideoUnavailable,
    VideoUnplayable,
    YouTubeTranscriptApi,
    YouTubeTranscriptApiException,
)

load_dotenv()

BASE_DIR = Path(__file__).resolve().parent
STATIC_DIR = BASE_DIR / "static"
STATIC_DIR.mkdir(exist_ok=True)

GEMINI_API_KEY_PLACEHOLDER = "PASTE_YOUR_GEMINI_API_KEY_HERE"
GEMINI_MODEL = os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite")

SUPPORTED_LANGUAGES = (
    "English",
    "Romanized Telugu",
    "Bilingual (English + Romanized Telugu)",
    "Hindi",
    "Hinglish",
    "Tamil",
    "Kannada",
    "Malayalam",
)

LANGUAGE_GUIDANCE: dict[str, str] = {
    "English": "Write all headings, explanations, and summaries in clear English.",
    "Romanized Telugu": (
        "Write in Romanized Telugu (Telugu words written strictly in Latin/English script, "
        "not Telugu Unicode script), keeping standard technical terms in English."
    ),
    "Bilingual (English + Romanized Telugu)": (
        "Write bilingually: state key concepts clearly in English and pair them with concise "
        "explanations in Romanized Telugu (Latin/English script, not Telugu Unicode script)."
    ),
    "Hindi": "Write all headings and explanations in natural Hindi (Devanagari script), keeping code/technical identifiers in English.",
    "Hinglish": "Write in conversational Hinglish (Hindi in Latin/English script mixed naturally with English technical terms).",
    "Tamil": "Write all headings and explanations in clear Tamil (Tamil script), keeping code/technical identifiers in English.",
    "Kannada": "Write all headings and explanations in clear Kannada (Kannada script), keeping code/technical identifiers in English.",
    "Malayalam": "Write all headings and explanations in clear Malayalam (Malayalam script), keeping code/technical identifiers in English.",
}

VIDEO_ID_PATTERN = re.compile(r"^[A-Za-z0-9_-]{11}$")

# Initialize Gemini client strictly in AI Studio mode when a key is present.
_startup_api_key = os.getenv("GEMINI_API_KEY", "").strip()
genai_client: Optional[genai.Client] = (
    genai.Client(api_key=_startup_api_key, vertexai=False)
    if _startup_api_key and _startup_api_key != GEMINI_API_KEY_PLACEHOLDER
    else None
)

# In-memory store for analyzed video transcripts and notes.
transcript_store: dict[str, dict[str, Any]] = {}
latest_video_id: Optional[str] = None

app = FastAPI(title="ClipSync-Live", version="0.1.0")
app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")


class AnalyzeRequest(BaseModel):
    """Payload for starting a transcript analysis stream."""

    url: str = Field(..., min_length=1)
    language: str = Field(default="English")

    @field_validator("language")
    @classmethod
    def validate_language(cls, value: str) -> str:
        if value not in SUPPORTED_LANGUAGES:
            raise ValueError(
                f"Unsupported language '{value}'. Choose one of: {', '.join(SUPPORTED_LANGUAGES)}"
            )
        return value


class ChatMessage(BaseModel):
    """Single prior conversation turn for chat context."""

    role: str
    content: str


class ChatRequest(BaseModel):
    """Payload for asking a follow-up question about a stored transcript."""

    question: str = Field(..., min_length=1)
    video_id: Optional[str] = None
    language: Optional[str] = None
    history: list[ChatMessage] = Field(default_factory=list)


class QuizRequest(BaseModel):
    """Payload for generating a 5-question MCQ quiz."""

    video_id: Optional[str] = None
    language: Optional[str] = None

    @field_validator("language")
    @classmethod
    def validate_optional_language(cls, value: Optional[str]) -> Optional[str]:
        if value is not None and value not in SUPPORTED_LANGUAGES:
            raise ValueError(
                f"Unsupported language '{value}'. Choose one of: {', '.join(SUPPORTED_LANGUAGES)}"
            )
        return value


class QuizQuestion(BaseModel):
    """Single multiple-choice revision question."""

    question: str
    options: list[str] = Field(..., min_length=4, max_length=4)
    correct_index: int = Field(..., ge=0, le=3)
    explanation: str


class QuizResponse(BaseModel):
    """Structured 5-question quiz payload."""

    questions: list[QuizQuestion] = Field(..., min_length=5, max_length=5)


def get_genai_client() -> genai.Client:
    """Return an AI Studio Gemini client using GEMINI_API_KEY."""
    global genai_client
    api_key = os.getenv("GEMINI_API_KEY", "").strip()
    if not api_key or api_key == GEMINI_API_KEY_PLACEHOLDER:
        raise HTTPException(
            status_code=500,
            detail="GEMINI_API_KEY is not configured. Please set a valid AI Studio API key in .env.",
        )
    if genai_client is None or _startup_api_key != api_key:
        genai_client = genai.Client(api_key=api_key, vertexai=False)
    return genai_client


def get_model_name() -> str:
    """Return the configured Gemini model name."""
    return os.getenv("GEMINI_MODEL", GEMINI_MODEL).strip() or "gemini-3.5-flash-lite"


def extract_video_id(url: str) -> str:
    """Extract an 11-character YouTube video ID from standard, short, or Shorts URLs."""
    raw = url.strip()
    if not raw:
        raise ValueError("YouTube URL cannot be empty.")

    if VIDEO_ID_PATTERN.match(raw):
        return raw

    if "://" not in raw:
        raw = f"https://{raw}"

    parsed = urlparse(raw)
    host = parsed.netloc.lower()
    if host.startswith("www."):
        host = host[4:]

    path_parts = [part for part in parsed.path.split("/") if part]
    candidate: Optional[str] = None

    if host == "youtu.be" and path_parts:
        candidate = path_parts[0]
    elif host in {"youtube.com", "m.youtube.com", "music.youtube.com", "youtube-nocookie.com"}:
        if parsed.path == "/watch" or (path_parts and path_parts[0] == "watch"):
            candidate = parse_qs(parsed.query).get("v", [None])[0]
        elif len(path_parts) >= 2 and path_parts[0] in {"shorts", "embed", "live", "v"}:
            candidate = path_parts[1]

    if candidate and VIDEO_ID_PATTERN.match(candidate):
        return candidate

    raise ValueError(
        "Could not extract a valid YouTube video ID. Supported formats: watch?v=..., youtu.be/..., /shorts/..."
    )


def format_timestamp(seconds: float) -> str:
    """Format seconds into [MM:SS]."""
    total_seconds = max(0, int(seconds))
    minutes, secs = divmod(total_seconds, 60)
    return f"[{minutes:02d}:{secs:02d}]"


def fetch_formatted_transcript(video_id: str) -> tuple[str, list[dict[str, Any]], str]:
    """Fetch YouTube captions via youtube-transcript-api and format with [MM:SS] timestamps."""
    api = YouTubeTranscriptApi()
    try:
        transcript_list = api.list(video_id)
        try:
            transcript = transcript_list.find_transcript(["en", "en-US", "en-GB", "en-IN"])
        except NoTranscriptFound:
            transcript = next(iter(transcript_list), None)
            if transcript is None:
                raise NoTranscriptFound(video_id, [], {})
        fetched = transcript.fetch()
    except (TranscriptsDisabled, NoTranscriptFound):
        raise HTTPException(
            status_code=404,
            detail=f"No captions or transcripts are available for video '{video_id}'.",
        )
    except (VideoUnavailable, VideoUnplayable, InvalidVideoId, AgeRestricted) as exc:
        raise HTTPException(
            status_code=404,
            detail=f"Video '{video_id}' is unavailable or restricted: {exc}",
        )
    except (CouldNotRetrieveTranscript, YouTubeTranscriptApiException) as exc:
        raise HTTPException(
            status_code=502,
            detail=f"Failed to fetch captions for video '{video_id}': {exc}",
        )

    snippets: list[dict[str, Any]] = []
    lines: list[str] = []
    for item in fetched.snippets:
        clean_text = " ".join(item.text.split())
        if not clean_text:
            continue
        ts = format_timestamp(item.start)
        snippets.append(
            {
                "timestamp": ts,
                "start": max(0, int(item.start)),
                "text": clean_text,
            }
        )
        lines.append(f"{ts} {clean_text}")

    if not lines:
        raise HTTPException(
            status_code=404,
            detail=f"Transcript for video '{video_id}' is empty.",
        )

    return "\n".join(lines), snippets, fetched.language


def get_stored_session(video_id: Optional[str]) -> dict[str, Any]:
    """Retrieve stored transcript metadata for the requested or most recent video."""
    target_id = video_id or latest_video_id
    if not target_id or target_id not in transcript_store:
        raise HTTPException(
            status_code=404,
            detail="No analyzed video transcript found in memory. Analyze a YouTube video first.",
        )
    return transcript_store[target_id]


def sse_event(payload: dict[str, Any]) -> str:
    """Serialize a dict as an SSE data frame."""
    return f"data: {json.dumps(payload, ensure_ascii=False)}\n\n"


@app.get("/")
def serve_index() -> Any:
    """Serve the ClipSync-Live frontend entrypoint."""
    index_path = STATIC_DIR / "index.html"
    if not index_path.is_file():
        return JSONResponse(
            status_code=404,
            content={"detail": "static/index.html not found yet. Complete Step 2 to add the frontend."},
        )
    return FileResponse(index_path)


@app.post("/api/analyze-stream")
def analyze_stream(req: AnalyzeRequest) -> StreamingResponse:
    """Extract captions, store transcript in memory, and stream structured notes via SSE."""
    global latest_video_id

    try:
        video_id = extract_video_id(req.url)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    client = get_genai_client()
    formatted_transcript, snippets, source_language = fetch_formatted_transcript(video_id)

    transcript_store[video_id] = {
        "video_id": video_id,
        "url": req.url,
        "language": req.language,
        "transcript_language": source_language,
        "formatted_transcript": formatted_transcript,
        "snippets": snippets,
        "notes": "",
    }
    latest_video_id = video_id

    lang_rule = LANGUAGE_GUIDANCE.get(req.language, f"Write in {req.language}.")
    prompt = f"""You are ClipSync-Live, an expert study-note generator.
Analyze the following timestamped YouTube transcript and produce clear, structured study notes.

Output Language: {req.language}
Language Instruction: {lang_rule}

Strict Formatting Rules:
1. Organize notes chronologically into logical sections starting with `[MM:SS] Topic Title` (using exact `[MM:SS]` timestamps from the transcript).
2. Under each `[MM:SS] Topic Title`, provide concise, high-signal bullet points (`- ...`) summarizing key ideas, definitions, steps, and takeaways.
3. Whenever code, commands, syntax, or mathematical/scientific formulas are discussed, include clean fenced code blocks (```lang ... ```) or formatted formula blocks.
4. Stay strictly faithful to the transcript; do not invent timestamps or outside claims.

Transcript:
{formatted_transcript}
"""

    def event_stream() -> Iterator[str]:
        yield sse_event(
            {
                "type": "meta",
                "video_id": video_id,
                "language": req.language,
                "transcript_language": source_language,
                "snippet_count": len(snippets),
                "snippets": snippets,
            }
        )

        collected_chunks: list[str] = []
        try:
            stream = client.models.generate_content_stream(
                model=get_model_name(),
                contents=prompt,
                config=types.GenerateContentConfig(temperature=0.3),
            )
            for chunk in stream:
                text = getattr(chunk, "text", None)
                if text:
                    collected_chunks.append(text)
                    yield sse_event({"type": "chunk", "text": text})

            transcript_store[video_id]["notes"] = "".join(collected_chunks)
            yield sse_event({"type": "done", "video_id": video_id})
        except Exception as exc:
            yield sse_event({"type": "error", "error": str(exc)})

    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@app.post("/api/chat")
def chat_with_transcript(req: ChatRequest) -> dict[str, Any]:
    """Answer follow-up questions strictly from the stored transcript with [MM:SS] timestamps."""
    question = req.question.strip()
    if not question:
        raise HTTPException(status_code=400, detail="Question cannot be empty.")

    session = get_stored_session(req.video_id)
    client = get_genai_client()

    preferred_language = req.language or session["language"]
    history_lines = "\n".join(
        f"{msg.role.capitalize()}: {msg.content}" for msg in req.history[-8:] if msg.content.strip()
    )
    history_block = f"\nRecent Conversation:\n{history_lines}\n" if history_lines else ""

    prompt = f"""You are ClipSync-Live Q&A assistant.
Answer the user's question strictly using the stored YouTube transcript below.

Language Rules:
- Answer in the same language/script as the user's question (for example: English, Romanized Telugu, Hindi, Hinglish, Tamil, Kannada, Malayalam, etc.).
- If the question's language is ambiguous or mixed, respond in {preferred_language}.

Citation & Grounding Rules:
- Always cite relevant moments using clickable `[MM:SS]` timestamps from the transcript (e.g., `[03:45]`).
- If the transcript does not cover the question, say so clearly without fabricating facts.
{history_block}
User Question: {question}

Stored Transcript:
{session["formatted_transcript"]}
"""

    try:
        response = client.models.generate_content(
            model=get_model_name(),
            contents=prompt,
            config=types.GenerateContentConfig(temperature=0.3),
        )
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Gemini chat request failed: {exc}") from exc

    answer = (response.text or "").strip()
    if not answer:
        raise HTTPException(status_code=502, detail="Empty response received from Gemini.")

    return {
        "video_id": session["video_id"],
        "answer": answer,
    }


@app.post("/api/quiz")
def generate_quiz(req: QuizRequest) -> dict[str, Any]:
    """Generate 5 revision MCQs with options, correct_index, and explanation in the selected language."""
    session = get_stored_session(req.video_id)
    client = get_genai_client()

    target_language = req.language or session["language"]
    lang_rule = LANGUAGE_GUIDANCE.get(target_language, f"Write in {target_language}.")

    prompt = f"""You are ClipSync-Live Quiz Generator.
Create exactly 5 multiple-choice revision questions based strictly on the transcript below.

Output Language: {target_language}
Language Instruction: {lang_rule}

Requirements:
- Return exactly 5 questions.
- Each question must have exactly 4 distinct answer options.
- `correct_index` must be the 0-based index (0, 1, 2, or 3) of the single correct option.
- `explanation` must be a concise 1-2 sentence explanation in {target_language} referencing `[MM:SS]` when helpful.

Stored Transcript:
{session["formatted_transcript"]}
"""

    try:
        response = client.models.generate_content(
            model=get_model_name(),
            contents=prompt,
            config=types.GenerateContentConfig(
                temperature=0.3,
                response_mime_type="application/json",
                response_schema=QuizResponse,
            ),
        )
        raw_text = (response.text or "").strip()
        quiz = QuizResponse.model_validate_json(raw_text)
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Failed to generate quiz JSON: {exc}") from exc

    return {
        "video_id": session["video_id"],
        "language": target_language,
        "questions": [q.model_dump() for q in quiz.questions],
    }
