import { useEffect, useRef, useState } from 'react'
import './App.css'

type MessageRole = 'user' | 'assistant'

type Message = {
  id: string
  role: MessageRole
  text?: string
  createdAt: string
  isPending?: boolean
  audioUrl?: string
  waveform?: number[]
  durationSeconds?: number
}

type RecordingState = 'idle' | 'recording' | 'sending'

// Simple utility to format time as HH:MM
const formatTime = (date: Date) =>
  date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })

const getAudioDuration = (audioUrl: string): Promise<number> =>
  new Promise((resolve) => {
    const audio = new Audio(audioUrl)
    const onLoaded = () => {
      resolve(Number.isFinite(audio.duration) ? audio.duration : 0)
      cleanup()
    }
    const onError = () => {
      resolve(0)
      cleanup()
    }
    const cleanup = () => {
      audio.removeEventListener('loadedmetadata', onLoaded)
      audio.removeEventListener('error', onError)
    }
    audio.addEventListener('loadedmetadata', onLoaded)
    audio.addEventListener('error', onError)
  })

// Generates simple fake waveform data for demo purposes
const generateWaveform = (barsCount: number, seed: number): number[] => {
  const values: number[] = []
  let x = seed || 1
  for (let i = 0; i < barsCount; i += 1) {
    // Simple pseudo random generator
    x = (x * 1103515245 + 12345) & 0x7fffffff
    const v = (x % 1000) / 1000
    values.push(0.2 + v * 0.8)
  }
  return values
}

type VoiceMessageProps = {
  audioUrl: string
  durationSeconds?: number
  waveform?: number[]
}

const VoiceMessage = ({ audioUrl, durationSeconds, waveform }: VoiceMessageProps) => {
  const [isPlaying, setIsPlaying] = useState(false)
  const [progress, setProgress] = useState(0)
  const audioRef = useRef<HTMLAudioElement | null>(null)

  useEffect(() => {
    const audio = audioRef.current
    if (!audio) return

    const handleEnded = () => setIsPlaying(false)
    const handleTimeUpdate = () => {
      if (!audio.duration || Number.isNaN(audio.duration)) return
      setProgress(audio.currentTime / audio.duration)
    }

    audio.addEventListener('ended', handleEnded)
    audio.addEventListener('timeupdate', handleTimeUpdate)

    return () => {
      audio.removeEventListener('ended', handleEnded)
      audio.removeEventListener('timeupdate', handleTimeUpdate)
    }
  }, [])

  const togglePlay = () => {
    const audio = audioRef.current
    if (!audio) return

    if (isPlaying) {
      audio.pause()
      setIsPlaying(false)
    } else {
      audio.play().then(
        () => setIsPlaying(true),
        () => setIsPlaying(false),
      )
    }
  }

  const displayDuration = durationSeconds ?? 3
  const minutes = Math.floor(displayDuration / 60)
  const seconds = displayDuration % 60
  const secondsStr = seconds.toString().padStart(2, '0')

  const bars = waveform ?? generateWaveform(32, audioUrl.length)

  return (
    <div className={`voice-message ${isPlaying ? 'voice-message--playing' : ''}`}>
      <button
        type="button"
        className={`voice-play-button ${isPlaying ? 'voice-play-button--playing' : ''}`}
        onClick={togglePlay}
      >
        {isPlaying ? '⏸' : '▶'}
      </button>

      <div className="voice-waveform">
        {bars.map((v, index) => {
          const threshold = (index + 1) / bars.length
          const played = progress >= threshold

          return (
            <div
              key={index}
              className={`voice-waveform-bar ${
                played ? 'voice-waveform-bar--played' : ''
              }`}
              style={{ height: `${30 + v * 70}%` }}
            />
          )
        })}
      </div>

      <span className="voice-duration">
        {minutes}:{secondsStr}
      </span>

      <audio ref={audioRef} src={audioUrl} preload="metadata" />
    </div>
  )
}

function App() {
  const [messages, setMessages] = useState<Message[]>([
    {
      id: 'welcome-1',
      role: 'assistant',
      text: 'Hi! I am the VoCode voice assistant. Press the microphone button to send a voice message.',
      createdAt: formatTime(new Date()),
    },
  ])
  const [recordingState, setRecordingState] = useState<RecordingState>('idle')
  const [error, setError] = useState<string | null>(null)
  const mediaRecorderRef = useRef<MediaRecorder | null>(null)
  const chunksRef = useRef<Blob[]>([])
  const chatEndRef = useRef<HTMLDivElement | null>(null)
  const recorderMimeTypeRef = useRef<string>('audio/webm')

  useEffect(() => {
    if (chatEndRef.current) {
      chatEndRef.current.scrollIntoView({ behavior: 'smooth' })
    }
  }, [messages])

  // Starts voice recording using MediaRecorder API
  const startRecording = async () => {
    if (recordingState !== 'idle') {
      return
    }
    try {
      setError(null)
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      // Prefer WAV when supported to simplify backend handling
      const preferredMime =
        (typeof MediaRecorder !== 'undefined' &&
          MediaRecorder.isTypeSupported('audio/wav')) ?
          'audio/wav' :
          'audio/webm'
      recorderMimeTypeRef.current = preferredMime
      const mediaRecorder = new MediaRecorder(stream, { mimeType: preferredMime })
      chunksRef.current = []

      mediaRecorder.ondataavailable = (event) => {
        if (event.data.size > 0) {
          chunksRef.current.push(event.data)
        }
      }

      mediaRecorder.onstop = async () => {
        if (!chunksRef.current.length) {
          setRecordingState('idle')
          stream.getTracks().forEach((track) => track.stop())
          mediaRecorderRef.current = null
          chunksRef.current = []
          return
        }

        const blob = new Blob(chunksRef.current, { type: recorderMimeTypeRef.current })
        await sendVoiceMessage(blob)
        stream.getTracks().forEach((track) => track.stop())
        mediaRecorderRef.current = null
        chunksRef.current = []
      }

      mediaRecorderRef.current = mediaRecorder
      mediaRecorder.start()
      setRecordingState('recording')
    } catch (err) {
      setError('The microphone could not be accessed. Check the permissions.')
      setRecordingState('idle')
    }
  }

  // Stops current recording session
  const stopRecording = () => {
    if (mediaRecorderRef.current && recordingState === 'recording') {
      mediaRecorderRef.current.stop()
      setRecordingState('sending')
    }
  }

  // Sends recorded audio blob to backend API
  const sendVoiceMessage = async (audioBlob: Blob) => {
    const id = crypto.randomUUID()

    const audioUrl = URL.createObjectURL(audioBlob)
    const approxDuration = Math.max(1, Math.round(audioBlob.size / 20000))
    const waveform = generateWaveform(36, audioBlob.size)

    const userMessage: Message = {
      id,
      role: 'user',
      audioUrl,
      waveform,
      durationSeconds: approxDuration,
      createdAt: formatTime(new Date()),
    }

    const pendingAssistant: Message = {
      id: `${id}-pending`,
      role: 'assistant',
      text: 'Processing your message...',
      createdAt: formatTime(new Date()),
      isPending: true,
    }

    setMessages((prev) => [...prev, userMessage, pendingAssistant])

    try {
      const formData = new FormData()
      const ext = recorderMimeTypeRef.current.includes('wav') ? 'wav' : 'webm'
      formData.append('file', audioBlob, `voice-message.${ext}`)

      const response = await fetch('/api/voice', {
        method: 'POST',
        body: formData,
      })

      if (!response.ok) {
        throw new Error(`Request failed with status ${response.status}`)
      }

      const contentType = response.headers.get('content-type') ?? ''

      // If backend returns streaming audio
      if (contentType.startsWith('audio/')) {
        const audioBlob = await response.blob()
        const assistantAudioUrl = URL.createObjectURL(audioBlob)
        const duration =
          (await getAudioDuration(assistantAudioUrl)) ||
          Math.max(1, Math.round(audioBlob.size / 32000)) // rough fallback
        const waveform = generateWaveform(36, audioBlob.size)

        setMessages((prev) =>
          prev.map((m) =>
            m.id === pendingAssistant.id
              ? {
                  ...m,
                  text: 'Assistant voice answer',
                  audioUrl: assistantAudioUrl,
                  waveform,
                  durationSeconds: Math.round(duration),
                  isPending: false,
                  createdAt: formatTime(new Date()),
                }
              : m,
          ),
        )
      } else {
        // Fallback: JSON response with text only
        const data = await response.json()
        const assistantText: string =
          data?.text ??
          'I have received your message, but server didn"t respond text'

        setMessages((prev) =>
          prev.map((m) =>
            m.id === pendingAssistant.id
              ? {
                  ...m,
                  text: assistantText,
                  isPending: false,
                  createdAt: formatTime(new Date()),
                }
              : m,
          ),
        )
      }
      setRecordingState('idle')
    } catch (err) {
      console.error(err)
      setError('Something get wrong. Try again.')
      setMessages((prev) => prev.filter((m) => m.id !== pendingAssistant.id))
      setRecordingState('idle')
    }
  }

  return (
    <div className="app">
      <header className="app-header">
        <div className="app-brand">
          <div className="app-logo">Vo</div>
          <div>
            <div className="app-title">VoCode</div>
            <div className="app-subtitle">Demo voice assistant</div>
          </div>
        </div>
      </header>

      <main className="app-main">
        <section className="chat">
          <div className="chat-messages">
            {messages.map((m) => (
              <div
                key={m.id}
                className={`chat-message chat-message--${m.role}`}
              >
                <div className="chat-bubble">
                  {m.audioUrl ? (
                    <VoiceMessage
                      audioUrl={m.audioUrl}
                      durationSeconds={m.durationSeconds}
                      waveform={m.waveform}
                    />
                  ) : (
                    <p>{m.text}</p>
                  )}
                  <span className="chat-meta">
                    {m.isPending ? '...' : m.createdAt}
                  </span>
                </div>
              </div>
            ))}
            <div ref={chatEndRef} />
          </div>
        </section>
      </main>

      <footer className="app-footer">
        {error && <div className="error-banner">{error}</div>}
        <div className="controls">
          <button
            className={`mic-button ${
              recordingState === 'recording' ? 'mic-button--recording' : ''
            }`}
            disabled={recordingState === 'sending'}
            onMouseDown={startRecording}
            onMouseUp={stopRecording}
            onTouchStart={(e) => {
              e.preventDefault()
              startRecording()
            }}
            onTouchEnd={(e) => {
              e.preventDefault()
              stopRecording()
            }}
          >
            {recordingState === 'recording'
              ? 'Recording...'
              : recordingState === 'sending'
                ? 'Sending...'
                : 'Press to speak'}
          </button>
          <div className="status-text">
            {recordingState === 'sending'
              ? 'We send and decrypt the message...'
              : 'Write down a message and get a reply!'}
          </div>
        </div>
      </footer>
    </div>
  )
}

export default App
