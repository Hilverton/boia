# Plano: geração de áudio (Runware)

## Contexto Runware
- Sem seção própria: tudo é `taskType: "audioInference"`, modo definido pelo modelo.
- Modos: música (`minimax:music@2.6`, prompt + lyrics/instrumental), TTS (`fishaudio:s2.1@pro`, `speech.text`, voice, speed), clonagem de voz (Fish, `inputs.referenceVoices` 1 item, áudio 1-90s + transcrição).
- Não verificados: SFX (Mirelo), Lyria, ACE-Step, MiniMax Speech, xAI TTS, etc. Validar schemas antes.
- Params comuns: `outputFormat` MP3|WAV|FLAC|OGG, `audioSettings` (só MP3/OGG), `numberResults` 1-4, `includeCost`, `deliveryMethod` sync|async.
- Resposta: `audioURL`, `audioUUID`, `cost`. URL vale 7 dias. Poll via `getResponse`.
- Preço por unidade: `output`, `utf8Byte`, `durationSecond`.

## Decisões
- Copiar fluxo async do vídeo (rota + polling), não o sync de imagem.
- Sem parâmetro de duração: slider de duração não se aplica; UI schema-driven por modo.
- Confirmar campo de sucesso no `getResponse` (`audioURL` inferido).

## Slice 1: banco e storage
- Migration `0012`: `alter type generation_type add value 'audio'`.
- Colunas `audio_path`/`audio_url` + check de prefixo do dono.
- Bucket `generations`: adicionar mimes audio/mpeg, wav, ogg, flac.
- Policy de storage select, grants anon, view `project_summaries`.
- Atualizar `database.types.ts`.

## Slice 2: backend Runware
- `catalog.ts`: `outputKind` retornar "audio" para text-to-audio/audio-to-audio. Cuidado: `audio-to-video` segue vídeo.
- `model-adapter.ts` e `types/index.ts`: `ModelMode` ganha "audio".
- Schema de áudio: parse de speech, lyrics, instrumental, formatos, voices.
- `pricing.ts`: unidades `output` e `utf8Byte`.
- Nova rota `api/runware/audio/route.ts` baseada em `video/route.ts` (zod, rate limit, insert `generating`, async).
- `generations/[id]/route.ts`: poll lê `audioURL`, baixa, extensão por content-type, grava `audio_path`.
- `lib/generations.ts`, `storage-orphans.ts`, `cleanup-orphans.mjs`, `csp.ts`, `download.ts`.

## Slice 3: UI
- `StudioApp.tsx`: `generateAudio`, polling, dispatcher.
- `PromptComposer.tsx`: toggle de modo "áudio", campos por modelo (letra, instrumental, texto de fala, voz, velocidade, formato).
- Clonagem: upload de referência de áudio + campo de transcrição (reusar `reference-*`).
- `MediaGallery.tsx`/`HomeView.tsx`: card de áudio com player e placeholder "Gerando áudio".
- `ImageDetailModal.tsx`: `<audio controls>`.
- Filtro "Áudio" já existe.
- Preço estimado no composer.

## Slice 4: skills e extras (opcional)
- `skill_output_type` enum e validações zod aceitarem "audio".
- `HelpPricingView.tsx`: linha de áudio.

## Testes e gates
- Unit: catálogo, pricing, validação da rota (copiar `pricing.test.ts`).
- RLS: `authz.rls.test.ts` cobre `audio_path`.
- Rodar typecheck, lint, test; smoke manual com música e TTS.

## Perguntas abertas
- Quais modelos suportar no v1: só MiniMax Music e Fish TTS, ou catálogo inteiro?
- Incluir clonagem de voz no v1?
- Skills com saída de áudio entram agora?
