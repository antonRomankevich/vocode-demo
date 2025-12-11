import io
import os
import re
import subprocess
import tempfile
from pydub import AudioSegment
from typing import Optional
from google.oauth2 import service_account
from google.cloud import texttospeech_v1beta1 as tts
from llama_cpp import Llama

from vocode.turn_based.synthesizer.base_synthesizer import BaseSynthesizer
from vocode.turn_based.transcriber.base_transcriber import BaseTranscriber
from vocode.turn_based.agent.base_agent import BaseAgent


class WhisperLocalTranscriber(BaseTranscriber):
    def __init__(self,
        whisper_exec: str,
        model_path: str
        ):
        self.whisper_exec = whisper_exec
        self.model_path = model_path

        self.whisper_cmd = [
            self.whisper_exec,
            "-m", self.model_path,
            "-nt"
        ]


    def transcribe(self, audio_segment: AudioSegment) -> str:
        with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as temp_wav:
            temp_path = temp_wav.name
            audio_segment.export(temp_path, format="wav")

        try:
            file_cmd = ["-f", temp_path]
            result = subprocess.run(self.whisper_cmd + file_cmd, capture_output=True, text=True)

            if result.returncode != 0:
                raise Exception(f"Whisper Error: {result.stderr}")

            return result.stdout.strip()

        finally:
            if os.path.exists(temp_path):
                os.remove(temp_path)

class GoogleSynthesizer(BaseSynthesizer):
    def __init__(
        self,
        service_account_file: str, 
        language_code: str = "en-US",
        voice_name: str = "en-US-Neural2-I",
        pitch: int = 0,
        speaking_rate: float = 1,
        sample_rate_hertz: int = 24000,
        audio_encoding=tts.AudioEncoding.LINEAR16,
        effects_profile_id: Optional[str] = None,
        enable_time_pointing: Optional[list] = [tts.SynthesizeSpeechRequest.TimepointType.TIMEPOINT_TYPE_UNSPECIFIED],
    ):
        credentials = service_account.Credentials.from_service_account_file(service_account_file)

        self.client = tts.TextToSpeechClient(credentials=credentials)

        self.voice = tts.VoiceSelectionParams(
            language_code=language_code,
            name=voice_name,
        )

        self.audio_config = tts.AudioConfig(
            audio_encoding=audio_encoding,
            sample_rate_hertz=sample_rate_hertz,
            speaking_rate=speaking_rate,
            pitch=pitch,
            effects_profile_id=effects_profile_id,
        )

        self.enable_time_pointing = enable_time_pointing

    def synthesize(self, message: str) -> AudioSegment:
        synthesis_input = tts.SynthesisInput(text=message)

        response = self.client.synthesize_speech(
            request=tts.SynthesizeSpeechRequest(
                input=synthesis_input,
                voice=self.voice,
                audio_config=self.audio_config,
                enable_time_pointing=self.enable_time_pointing,
            )
        )

        return AudioSegment.from_wav(io.BytesIO(response.audio_content))

class LLamaAgent(BaseAgent):
    def __init__(
        self,
        model_path: str,
        system_prompt: str = "",
        initial_message: Optional[str] = None,
    ):
        self.llm = Llama(
            model_path=model_path,
            n_gpu_layers=-1,
            n_ctx=4096,
            verbose=False
        )

        self.system_prompt = system_prompt

    def respond(self, input_text: str):
        pattern = r'<think>.*?</think>'
        messages = [
            {"role": "system", "content": self.system_prompt},
            {"role": "user", "content": input_text},
        ]
        output = self.llm.create_chat_completion(messages=messages)
        output_text = output['choices'][0]['message']['content']
        return re.sub(pattern, '', output_text, flags=re.DOTALL)

class TurnBasedConversation:
    def __init__(
        self,
        transcriber: BaseTranscriber,
        agent: BaseAgent,
        synthesizer: BaseSynthesizer,
    ):
        self.transcriber = transcriber
        self.agent = agent
        self.synthesizer = synthesizer
        self.buffer = io.BytesIO()

    def respond(self, file, format):
        input_audio = AudioSegment.from_file(file, format=format)
        input_text = self.transcriber.transcribe(input_audio)
        output_text = self.agent.respond(input_text)
        output_audio = self.synthesizer.synthesize(output_text)

        output_audio.export(self.buffer, format="wav")
        self.buffer.seek(0)

        return self.buffer