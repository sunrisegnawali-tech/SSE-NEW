# SSE-NEW

First slice of Helios voice for Sunrise Saves Energy. Internal owner is RELAY. The customer still hears Helios.

This is a testable path. It is not a live customer line. A human attaches an existing Twilio number later. This repo does not buy numbers.

## IN SCOPE

1. Shared doctrine module used by both inbound and outbound. One system prompt. One refusal table. One consent check. Do not fork two personalities.
2. Inbound: answer people who contacted us first.
3. Outbound: only to a known contact with current express consent and an inbound source. Hard-block purchased lists, telemarketing, door knock. Fail closed if source or consent is missing.
4. Reliability: fail closed on missing consent, unknown identity, missing GHL contact, or missing scheme fact. Prefer a missed call over a wrong promise. Idempotent GHL transcript write. Retry with backoff. No duplicate contact create. Circuit-break outbound if error rate spikes. Structured logs. Health endpoint.
5. Still Grok latest voice, Twilio phone only, GHL store only. No GHL Voice. No number buy. Test contact only `I0TJEjUvVJ2klfbX1OPb` / `hisunriseg@gmail.com`.
6. Australian English, warm, short, no em dashes, no emojis, no free, no you-qualify, no prices.

## OUT OF SCOPE

- Live customer numbers
- An open dialer
- Purchased lists, telemarketing, or door knock
- GHL Voice AI
- Buying or provisioning a Twilio number
- SMS, booking, or ads forms
- A cloned voice
- A second personality for outbound
- Guessing rebates, prices, costs, margins, or certificate values

Outbound is a gated job (`POST /jobs/outbound`). It does not dial in this slice. `OUTBOUND_DIAL_ENABLED` stays false.

## Voice product used

**xAI Grok Speech to Speech** (Voice Agent / realtime), model alias `grok-voice-latest`.

- Docs: [Speech to Speech](https://docs.x.ai/developers/model-capabilities/audio/speech-to-speech)
- WebSocket: `wss://api.x.ai/v1/realtime?model=grok-voice-latest`
- `grok-voice-latest` is documented as the alias for `grok-voice-think-fast-2.0`
- Speaking voice: built-in Grok voice `eve` (generic, not a cloned person)
- Aussie-friendly tone lives in the shared doctrine, not in a custom clone
- Audio: native G.711 μ-law `audio/pcmu` both ways

Twilio is the phone path only. Grok is the listening and speaking brain. GoHighLevel is the conversation store after the call.

ConversationRelay is not used. Twilio ConversationRelay can only speak through Twilio TTS providers.

## Architecture

```
Inbound caller
  -> Twilio inbound PSTN
  -> POST /voice
  -> Media Streams
  -> RELAY (same doctrine + same memory)
  -> Grok Speech to Speech (Helios / eve)

Gated outbound job
  -> POST /jobs/outbound
  -> consent + inbound source + known test contact
  -> fail closed if any check is missing
  -> queued only, no live dial in this slice
```

## Local run

Needs Node 20+.

```bash
cp .env.example .env
npm install
npm test
npm start
```

Expose the server so Twilio can reach it:

```bash
ngrok http 3000
```

Set `PUBLIC_HOST` to the ngrok host only, no scheme.

A human attaches an existing Twilio number later:

1. Twilio Console -> Phone Numbers -> a number you already own
2. Voice -> A call comes in -> Webhook
3. URL: `https://your-tunnel.ngrok.app/voice`
4. Method: HTTP POST

Do not buy a number in this pull request. Do not point this at a live customer book.

Health check: `GET /health`

## Required env

See `.env.example`. Secrets stay in env.

| Name | Purpose |
| --- | --- |
| `TWILIO_ACCOUNT_SID` | Twilio account |
| `TWILIO_AUTH_TOKEN` | Webhook signature validation |
| `PUBLIC_HOST` | Public host for `/voice` and `/media-stream` |
| `XAI_API_KEY` | xAI Grok Speech to Speech key |
| `XAI_VOICE_MODEL` | Default `grok-voice-latest` |
| `XAI_VOICE` | Default built-in `eve` |
| `GHL_PRIVATE_TOKEN` | Private Integration token |
| `GHL_LOCATION_ID` | Locked to `Z0KEmcSTVf0Vvc4GzrwK` |
| `GHL_TEST_CONTACT_ID` | Locked to `I0TJEjUvVJ2klfbX1OPb` |
| `GHL_WRITE_ENABLED` | `false` disables the post-call write |
| `INBOUND_ALLOWED_FROM` | Optional inbound allowlist |
| `OUTBOUND_JOBS_ENABLED` | Default `false`. Gated job only |
| `OUTBOUND_DIAL_ENABLED` | Default `false`. Do not turn on for live numbers |
| `OUTBOUND_JOB_TOKEN` | Required when jobs are enabled |

## Doctrine and memory

- One prompt: `prompts/doctrine.md`
- One refusal table and one consent check: `src/doctrine.ts`
- Shared memory: `src/memory.ts`
- Internal owner: RELAY
- Public voice: Helios

## GHL post-call write

Writes only to the existing test contact. Idempotent. Retries 5xx with backoff. Never creates a contact.

- Location: `Z0KEmcSTVf0Vvc4GzrwK`
- Contact: `I0TJEjUvVJ2klfbX1OPb` / `hisunriseg@gmail.com`
- Disable: `GHL_WRITE_ENABLED=false`

## Tests

```bash
npm test
```
