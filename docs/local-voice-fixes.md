# Local voice: architecture, setup and compatibility

Ham Radio edition supports a local speech-to-text → tool-capable LLM → text-to-speech pipeline. OpenAI is optional. The browser talks to the app's same-origin `/api/local-voice` proxy; backend credentials stay on the server.

## Requirements

- A trusted HTTPS app URL for a remote microphone. Plain HTTP to a LAN IP is not a secure microphone context; localhost is suitable on the same laptop.
- A **Speaches-compatible Realtime WebSocket server**, with speech recognition and synthesis models installed.
- A local tool-calling LLM endpoint, such as Ollama, configured as the speech server's chat backend. Ollama alone does not supply this app's microphone transport, recognition and audio pipeline.
- RAM/VRAM sufficient for the chosen models. No particular GPU or model size is assumed; start small, validate tool calls and measure end-to-end latency.

Follow the deployment instructions for [Speaches](https://github.com/speaches-ai/speaches) and [Ollama](https://github.com/ollama/ollama). Pin the tested server image/version. This repository does not install either service or download models automatically.

Example app `.env` (use model IDs actually installed on your backend):

```dotenv
GEV_VOICE_BACKEND=local
GEV_LOCAL_VOICE_TARGET=http://127.0.0.1:8000
GEV_LOCAL_VOICE_API_KEY=
GEV_LOCAL_VOICE_MODEL=llama3.1:8b
GEV_LOCAL_VOICE_STT_MODEL=Systran/faster-distil-whisper-small.en
GEV_LOCAL_VOICE_TTS_MODEL=speaches-ai/Kokoro-82M-v1.0-ONNX
GEV_LOCAL_VOICE_TTS_VOICE=af_heart
```

For a separate speech host, replace loopback with its private service address. Keep it behind your firewall. **SPACE → Local voice model** lists only administrator-allowlisted, already-installed models. `GEV_LOCAL_VOICE_MODELS_JSON` entries accept `id`, `label`, `note`, and optional `compactTools`. Selecting a model does not download it or change GPU placement. Restart the app after environment changes.

## Verify each stage

1. Open trusted HTTPS; allow the microphone in the browser and OS.
2. Click **Test speaker**. Check tab mute and laptop output selection.
3. Enable the mic. Hold Space to speak, release, then wait for the reply. Recognized text appears above the mic.
4. Try “Show me all of the Iridium satellites.” Confirm the map and spoken result; a moving input meter does not prove recognition or tool execution.
5. Try a ham pass request. Calculated radio details are read from the actual tool result.

`node scripts/qa-local-voice.mjs` exercises synthetic audio, VAD, recognition, tool dispatch and a PCM reply on a configured app host. It does not use a microphone. Its map-action result is a fixture; action tests and live-browser tests cover map application.

## Turn handling and Speaches compatibility

The app intentionally uses half-duplex turns: input is gated during recognition, generation, actions and reply audio. Muted push-to-talk frames continue as PCM silence so VAD can end the utterance. Sessions request `create_response: false`; the browser creates a response only after nonempty transcription and reports an error if the server fails to acknowledge this setting.

One tested Speaches build parsed partial `turn_detection` settings as `NotGiven`: `TurnDetection.prefix_padding_ms` was required while the session handler rejected configuring it. If your pinned build has this exact defect, the compatibility changes are:

1. In `src/speaches/types/realtime.py`, give `TurnDetection.prefix_padding_ms` a default of `0`.
2. In `src/speaches/realtime/session_event_router.py`, reject prefix padding only when `"prefix_padding_ms" in event.session.turn_detection.model_fields_set`.

Check upstream first; newer versions may already fix it. Build a reproducible derivative image or mount versioned patched modules. Editing only a running container loses the fix on recreation. Re-run voice QA after speech-server or model upgrades.

## Privacy and limits

Local voice processes speech on your configured services, but maps, geocoding and live feeds still contact their providers. Profiles do not save microphone recordings, transcripts or API keys. Not every “OpenAI-compatible” endpoint implements the necessary Realtime and tool protocol.
