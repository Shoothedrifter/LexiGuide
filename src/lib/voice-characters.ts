import alexPortrait from '../assets/characters/alex.webp'
import alexPreview from '../assets/characters/alex-preview.mp3'
import annaPortrait from '../assets/characters/anna.webp'
import annaPreview from '../assets/characters/anna-preview.mp3'
import bellaPortrait from '../assets/characters/bella.webp'
import bellaPreview from '../assets/characters/bella-preview.mp3'
import benjaminPortrait from '../assets/characters/benjamin.webp'
import benjaminPreview from '../assets/characters/benjamin-preview.mp3'
import charlesPortrait from '../assets/characters/charles.webp'
import charlesPreview from '../assets/characters/charles-preview.mp3'
import clairePortrait from '../assets/characters/claire.webp'
import clairePreview from '../assets/characters/claire-preview.mp3'
import davidPortrait from '../assets/characters/david.webp'
import davidPreview from '../assets/characters/david-preview.mp3'
import dianaPortrait from '../assets/characters/diana.webp'
import dianaPreview from '../assets/characters/diana-preview.mp3'
import type { VoiceName } from './tts'

export const CHARACTER_PREVIEW_TEXT = 'Let’s take it one step at a time. What do you notice first?'

interface VoiceCharacterAsset {
  portrait: string
  preview: string
  backdrop: string
}

export const VOICE_CHARACTERS: Readonly<Record<VoiceName, Readonly<VoiceCharacterAsset>>> = {
  anna: { portrait: annaPortrait, preview: annaPreview, backdrop: '#e8f5e9' },
  claire: { portrait: clairePortrait, preview: clairePreview, backdrop: '#f0e9f4' },
  diana: { portrait: dianaPortrait, preview: dianaPreview, backdrop: '#fbeedc' },
  bella: { portrait: bellaPortrait, preview: bellaPreview, backdrop: '#e2f0eb' },
  alex: { portrait: alexPortrait, preview: alexPreview, backdrop: '#e8edf8' },
  benjamin: { portrait: benjaminPortrait, preview: benjaminPreview, backdrop: '#e3f2fd' },
  charles: { portrait: charlesPortrait, preview: charlesPreview, backdrop: '#f4e7ea' },
  david: { portrait: davidPortrait, preview: davidPreview, backdrop: '#e5eff3' },
}
