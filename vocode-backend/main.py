from functools import lru_cache
from pathlib import Path
from subprocess import CalledProcessError

from fastapi import Depends, FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse

from utils import GoogleSynthesizer, LLamaAgent, TurnBasedConversation, WhisperLocalTranscriber


BASE_DIR = Path(__file__).parent
MODELS_DIR = BASE_DIR / "models"
WHISPER_DIR = BASE_DIR / "whisper.cpp"
WHISPER_EXEC = WHISPER_DIR / "whisper-cli.exe"
WHISPER_MODEL = MODELS_DIR / "ggml-large-v3-turbo-q5_0.bin"
LLAMA_MODEL = MODELS_DIR / "Qwen3-0.6B-Q5_K_S.gguf"
CREDENTIALS_FILE = BASE_DIR / "credentials.json"


@lru_cache(maxsize=1)
def get_transcriber() -> WhisperLocalTranscriber:
    return WhisperLocalTranscriber(str(WHISPER_EXEC), str(WHISPER_MODEL))


@lru_cache(maxsize=1)
def get_agent() -> LLamaAgent:
    system_prompt = "Answer user's questions based on relevant information /no_think"
    return LLamaAgent(str(LLAMA_MODEL), system_prompt)


@lru_cache(maxsize=1)
def get_synthesizer() -> GoogleSynthesizer:
    return GoogleSynthesizer(str(CREDENTIALS_FILE))


def get_conversation() -> TurnBasedConversation:
    transcriber = get_transcriber()
    agent = get_agent()
    synthesizer = get_synthesizer()
    return TurnBasedConversation(transcriber, agent, synthesizer)


app = FastAPI(title="VoCode Demo Backend")

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173"
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

@app.post("/api/voice")
async def voice_handler(
    file: UploadFile = File(...),
    conversation = Depends(get_conversation)
    ) -> StreamingResponse:

    file_format = file.filename.split(".")[-1]
    if file_format not in ("mp3", "wav", "webm"):
        raise HTTPException(status_code=400, detail="Only FFmpeg compatible files are supported")
    try:
        output_buffer = conversation.respond(file.file, format=file_format)

        return StreamingResponse(output_buffer, media_type=f"audio/wav", headers={"Content-Disposition": f"attachment; filename=output.wav"})
    
    except CalledProcessError:
        raise HTTPException(status_code=500, detail="Audio conversion failed")
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))
