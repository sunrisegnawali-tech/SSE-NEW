# SSE-NEW

First slice of Helios inbound voice for Sunrise Saves Energy.

This is a testable inbound call path. It is not a live customer line. A human attaches an existing Twilio number later. This repo does not buy numbers and does not place outbound calls.

## Voice product used

**xAI Grok Speech to Speech** (Voice Agent / realtime), model alias `grok-voice-latest`.

- Docs: [Speech to Speech](https://docs.x.ai/developers/model-capabilities/audio/speech-to-speech)
- WebSocket: `wss://api.x.ai/v1/realtime?model=grok-voice-latest`
- `grok-voice-latest` is documented as the alias for `grok-voice-think-fast-2.0`
- Speaking voice: built-in Grok voice `eve` (generic, not a cloned person)
- Audio: native G.711 μ-law `audio/pcmu` both ways, so Twilio Media Streams does not transcode

Twilio is the inbound PSTN / media path only. Grok is the listening and speaking brain. GoHighLevel is the conversation store after the call.

ConversationRelay is not used. Twilio ConversationRelay can only speak through Twilio TTS providers (Polly, Google, Deepgram, ElevenLabs). That would not be Grok voice.

xAI also documents a SIP phone-call path (`sip:{number}@sip.voice.x.ai` plus `POST /v2/phone-numbers`). That path is not wired in this slice. It needs a human to register a number and a SIP trunk. We do not buy or provision a number here.

Official xAI telephony example that this slice follows: [Twilio Phone Agent cookbook](https://github.com/xai-org/xai-cookbook/tree/main/voice-examples/agent/telephony).

## Architecture

```
Caller
  -> Twilio inbound PSTN
  -> POST /voice (TwiML)
  -> <Connect><Stream> Media Streams (μ-law)
  -> this service
  -> wss://api.x.ai/v1/realtime?model=grok-voice-latest
  -> Grok Speech to Speech (eve)
  -> after hangup, optional GHL Custom inbound message
     on contact I0TJEjUvVJ2klfbX1OPb only
```

Helios is the public voice. Never a personal name. Never the title CEO.

## Local run

Needs Node 20+.

```bash
cp .env.example .env
# fill XAI_API_KEY, TWILIO_AUTH_TOKEN, PUBLIC_HOST, and optionally GHL_PRIVATE_TOKEN
npm install
npm test
npm start
```

Expose the server so Twilio can reach it (ngrok or similar):

```bash
ngrok http 3000
```

Set `PUBLIC_HOST` to the ngrok host only, no scheme. Example: `your-tunnel.ngrok.app`.

Then a human attaches an existing Twilio number:

1. Twilio Console -> Phone Numbers -> the number you already own
2. Voice -> A call comes in -> Webhook
3. URL: `https://your-tunnel.ngrok.app/voice`
4. Method: HTTP POST
5. Save

Do not buy a number in this pull request. Do not point this webhook at a live customer line until you are ready.

Health check: `GET /health`

Media stream: Twilio opens `wss://<PUBLIC_HOST>/media-stream`

## Required env

See `.env.example`. Secrets stay in env. Never commit tokens.

| Name | Purpose |
| --- | --- |
| `TWILIO_ACCOUNT_SID` | Twilio account |
| `TWILIO_AUTH_TOKEN` | Webhook signature validation |
| `PUBLIC_HOST` | Public host Twilio uses for `/voice` and `/media-stream` |
| `XAI_API_KEY` | xAI Grok Speech to Speech key |
| `XAI_REALTIME_URL` | Default `wss://api.x.ai/v1/realtime` |
| `XAI_VOICE_MODEL` | Default `grok-voice-latest` |
| `XAI_VOICE` | Default built-in `eve` |
| `GHL_PRIVATE_TOKEN` | GoHighLevel Private Integration token |
| `GHL_LOCATION_ID` | Locked to `Z0KEmcSTVf0Vvc4GzrwK` |
| `GHL_TEST_CONTACT_ID` | Locked to `I0TJEjUvVJ2klfbX1OPb` |
| `GHL_WRITE_ENABLED` | `false` disables the post-call write |
| `INBOUND_ALLOWED_FROM` | Optional E.164 allowlist. Empty accepts any inbound caller |
| `RECORD_CALLS` | `true` starts a Twilio recording so a URL can be stored if Twilio sends one |

## GHL post-call write

After the media stream stops, the service can post the transcript (and a recording URL if Twilio later sends one) as a Custom inbound conversation message.

- Location: `Z0KEmcSTVf0Vvc4GzrwK`
- Contact: `I0TJEjUvVJ2klfbX1OPb` / `hisunriseg@gmail.com`
- Endpoint: `POST https://services.leadconnectorhq.com/conversations/messages/inbound`
- Disable: set `GHL_WRITE_ENABLED=false`

The writer refuses any other contact id. It does not create contacts. It does not enable GHL Voice AI.

## Hard locks

- Inbound only. Outbound Direction is rejected. There is no outbound TwiML or `calls.create`.
- No telemarketing.
- No GHL Voice AI. Catch stays Draft. No workflow publish.
- No cloned voice.
- No "free". No "you qualify". No prices, costs, margins, or certificate values. UNKNOWN stays UNKNOWN.
- Public phone on copy: 1300 130 786. Sales: sales@sunrisesavesenergy.com.au
- Accredited provider under the Victorian Energy Upgrades program, not the Victorian Government
- Australian English. No em dashes. No emojis.

Helios prompt and tool policy: `prompts/helios.md`

## Tests

```bash
npm test
```

Coverage:

- inbound allowlist
- no outbound
- GHL write only to the test contact, and easy to disable
- refusal lines in the Helios prompt
