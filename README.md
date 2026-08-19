# SSE-NEW

Helios voice for Sunrise Saves Energy. Internal owner is RELAY. The customer still hears Helios.

Founder lock: 19 Aug 2026, Melbourne. Outbound is the main job. Inbound still answers. Same doctrine, same memory, no second personality.

This is a testable path. It is not a live customer line. A human attaches an existing Twilio number later. This repo does not buy numbers. Do not buy 1300.

## IN SCOPE

1. Shared doctrine module used by both inbound and outbound. One system prompt. One refusal table. One consent check. Do not fork two personalities.
2. Sales consultant close for heat pump hot water and battery. Super friendly Australian English. Lowest latency. Advanced listen. Smooth reply. Do not talk over the caller.
3. Inbound: answer people who contacted us first.
4. Outbound: gated dial behind flags. Default `OUTBOUND_DIAL_ENABLED` may be true only for the allowlisted test contact. Hard fail closed if there is no inbound source, no current express consent, unknown identity, not the test contact, or a purchased list / telemarket / door knock source.
5. Knowledge folder loaded at boot. Facts not in the pack are UNKNOWN. Rough quote only from the verified book, and it is not a promise.
6. Reliability: fail closed on missing consent, unknown identity, missing GHL contact, or missing scheme fact. Prefer a missed call over a wrong promise. Idempotent GHL transcript write. Retry with backoff. No duplicate contact create. Circuit-break outbound if error rate spikes. Structured logs. Health endpoint.
7. Still Grok latest voice, Twilio phone only, GHL store only. No GHL Voice. No number buy. Test contact only `I0TJEjUvVJ2klfbX1OPb` / `hisunriseg@gmail.com`.
8. Deployable on public HTTPS (Fly or Railway). Twilio Console points at that host.

## OUT OF SCOPE

- Live customer numbers
- An open dialer
- Purchased lists, telemarketing, or door knock
- GHL Voice AI
- Buying or provisioning a Twilio number, including 1300
- SMS, booking, or ads forms
- A cloned voice
- A second personality for outbound
- Talking money, finance, costs, margins, or inventing market prices
- Naming government scheme papers or their short codes, or speaking a count, price, or trading value for them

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
  -> RELAY (same doctrine + same memory + same knowledge)
  -> Grok Speech to Speech (Helios / eve)

Gated outbound job
  -> POST /jobs/outbound
  -> consent + inbound source + known test contact
  -> fail closed if any check is missing
  -> Twilio CreateCall to the test contact only
  -> POST /voice/outbound TwiML
  -> Media Streams
  -> same Helios / RELAY session
```

Never open a dialer. Never dial 1300.

## Public HTTPS host

This app is deployable with the repo `Dockerfile`, `fly.toml`, and `railway.toml`.

After deploy, set `PUBLIC_HOST` to the host only, no scheme. Example: `sse-helios-relay.fly.dev`.

Public URL:

`https://<PUBLIC_HOST>`

Exact Twilio Console fields for an existing number. Do not buy 1300.

1. Twilio Console -> Phone Numbers -> Manage -> Active Numbers -> the number you already own
2. Voice Configuration -> A call comes in
3. Webhook
4. URL: `https://<PUBLIC_HOST>/voice`
5. HTTP POST
6. Media Streams is not a Console field. TwiML opens `wss://<PUBLIC_HOST>/media-stream`

Gated outbound uses Twilio REST CreateCall with TwiML URL `https://<PUBLIC_HOST>/voice/outbound`. That is not an open dialer.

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

Health check: `GET /health`

## Required env

See `.env.example`. Secrets stay in env.

| Name | Purpose |
| --- | --- |
| `TWILIO_ACCOUNT_SID` | Twilio account |
| `TWILIO_AUTH_TOKEN` | Webhook signature validation and gated CreateCall |
| `TWILIO_FROM_NUMBER` | Existing From number for gated test-contact dials. Never 1300 |
| `PUBLIC_HOST` | Public host for `/voice` and `/media-stream` |
| `XAI_API_KEY` | xAI Grok Speech to Speech key |
| `XAI_VOICE_MODEL` | Default `grok-voice-latest` |
| `XAI_VOICE` | Default built-in `eve` |
| `GHL_PRIVATE_TOKEN` | Private Integration token |
| `GHL_LOCATION_ID` | Locked to `Z0KEmcSTVf0Vvc4GzrwK` |
| `GHL_TEST_CONTACT_ID` | Locked to `I0TJEjUvVJ2klfbX1OPb` |
| `GHL_WRITE_ENABLED` | `false` disables the post-call write |
| `INBOUND_ALLOWED_FROM` | Optional inbound allowlist |
| `OUTBOUND_JOBS_ENABLED` | Default `true`. Gated job only |
| `OUTBOUND_DIAL_ENABLED` | Default `true`. Still only the allowlisted test contact |
| `OUTBOUND_TEST_TO` | Optional default To for the test contact. Never 1300 |
| `OUTBOUND_JOB_TOKEN` | Required when jobs are enabled |

## Doctrine, knowledge, and memory

- One prompt: `prompts/doctrine.md`
- One refusal table and one consent check: `src/doctrine.ts`
- Knowledge loaded at boot: `knowledge/hws-playbook.md`, `knowledge/sales-academy.md`, `knowledge/quote-book.md`
- Shared memory: `src/memory.ts`
- Internal owner: RELAY
- Public voice: Helios

If they ask about government support, Helios says it depends on the eligible system and we confirm that in the written quote. It does not name those papers.

## GHL post-call write

Writes only to the existing test contact. Idempotent. Retries 5xx with backoff. Never creates a contact.

- Location: `Z0KEmcSTVf0Vvc4GzrwK`
- Contact: `I0TJEjUvVJ2klfbX1OPb` / `hisunriseg@gmail.com`
- Disable: `GHL_WRITE_ENABLED=false`

## Tests

```bash
npm test
```
