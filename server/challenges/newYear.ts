import type { Challenge } from '../challengeTypes.js'
import { defaultTimer } from './timers.js'

/** Nyårslistan — dras bara när spellistan "Nyår" är vald. */
const raw: Omit<Challenge, 'id' | 'onlyDeck' | 'timeLimitSeconds'>[] = [
  {
    title: 'Nyårsraketen',
    description:
      'Var en nyårsraket med bara kropp och röst: stubin, uppskjutning och explosion. Mest spektakulär vinner.',
    type: 'creative',
    submissionMode: 'physical',
  },
  {
    title: 'Konfettiregn',
    description:
      'Skapa det festligaste konfettiregnet av något ofarligt du hittar i rummet. Du städar själv efteråt.',
    type: 'creative',
    submissionMode: 'physical',
  },
  {
    title: 'Årets outfit',
    description:
      'Gör dig så galaklädd du kan med saker som inte är kläder. Mest röda mattan vinner.',
    type: 'creative',
    submissionMode: 'physical',
  },
  {
    title: 'Tolvslaget',
    description:
      'Spela upp tolv klockslag med tolv olika ljud. Mest högtidligt framförande vinner.',
    type: 'creative',
    submissionMode: 'physical',
  },
  {
    title: 'Årets fyrverkeri',
    description:
      'Rita det fyrverkeri som borde avsluta det här året. Ge det gärna ett namn.',
    type: 'creative',
    submissionMode: 'draw',
  },
  {
    title: 'Året som gått',
    description:
      'Rita hela ditt år i en enda bild. Inga ord. Testledaren ska kunna förstå vad som hände.',
    type: 'creative',
    submissionMode: 'draw',
  },
  {
    title: 'Porträtt från framtiden',
    description:
      'Rita testledaren på nyårsafton om exakt tio år.',
    type: 'creative',
    submissionMode: 'draw',
  },
  {
    title: 'Nyårskortet',
    description:
      'Rita ett nyårskort från hela sällskapet till någon som inte är här.',
    type: 'creative',
    submissionMode: 'draw',
  },
  {
    title: 'Nyårstalet',
    description:
      'Skriv öppningen på Kungens nyårstal, om Kungen hade varit på den här festen. Max tre meningar.',
    type: 'creative',
    submissionMode: 'text',
  },
  {
    title: 'Nyårslöfte åt en annan',
    description:
      'Skriv ett nyårslöfte åt personen till höger om dig. Mest träffsäkert vinner.',
    type: 'subjective',
    submissionMode: 'text',
  },
  {
    title: 'Sämsta löftet',
    description:
      'Skriv det sämsta nyårslöfte som ändå går att hålla ett helt år.',
    type: 'subjective',
    submissionMode: 'text',
  },
  {
    title: 'Spådomen',
    description:
      'Skriv en mycket specifik spådom om testledarens nya år. Mest oroande trovärdig vinner.',
    type: 'subjective',
    submissionMode: 'text',
  },
  {
    title: 'Årets rubrik',
    description:
      'Sammanfatta ditt år som en löpsedel. Max åtta ord.',
    type: 'subjective',
    submissionMode: 'text',
  },
  {
    title: 'Recension av året',
    description:
      'Skriv en recension av året som om det vore en restaurang. Glöm inte betyget.',
    type: 'subjective',
    submissionMode: 'text',
  },
  {
    title: 'Skåla utan glas',
    description:
      'Håll en skål för det mest obetydliga föremålet i rummet. Mest rörande tal vinner.',
    type: 'subjective',
    submissionMode: 'physical',
  },
  {
    title: 'Årets tacktal',
    description:
      'Du har just vunnit priset ”Årets gäst”. Håll ett tacktal på högst 30 sekunder.',
    type: 'subjective',
    submissionMode: 'physical',
  },
  {
    title: 'Nyårskramen',
    description:
      'Visa hur man hälsar gott nytt år på någon vars namn man har glömt. Mest smärtsamt igenkännbar vinner.',
    type: 'subjective',
    submissionMode: 'physical',
  },
  {
    title: 'Något från i år',
    description:
      'Hämta det föremål som bäst sammanfattar ditt år. Snabbast tillbaka med en godkänd förklaring vinner.',
    type: 'speed',
    submissionMode: 'physical',
  },
  {
    title: 'Glitterjakten',
    description:
      'Hämta det mest glittriga du kan hitta. Snabbast vinner, men testledaren måste bli bländad.',
    type: 'speed',
    submissionMode: 'physical',
  },
  {
    title: 'Tolv saker',
    description:
      'Samla tolv olika små saker och lägg dem i en cirkel som en urtavla. Snabbast klar vinner.',
    type: 'speed',
    submissionMode: 'physical',
  },
  {
    title: 'Baklängesnedräkning',
    description:
      'Räkna från 1 till 30 men byt ut varje tal i treans tabell mot ”Skål!”. Snabbast utan fel vinner.',
    type: 'speed',
    submissionMode: 'physical',
  },
  {
    title: 'Exakt en minut',
    description:
      'Blunda och räck upp handen när du tror att exakt 60 sekunder har gått. Närmast vinner. Testledaren tar tid.',
    type: 'endurance',
    submissionMode: 'physical',
  },
  {
    title: 'Frusen skål',
    description:
      'Stå blickstilla mitt i en skål med armen utsträckt. Sist kvar i posen vinner.',
    type: 'endurance',
    submissionMode: 'physical',
  },
  {
    title: 'Nyårsleendet',
    description:
      'Håll ditt bredaste nyårsfotoleende utan att skratta eller slappna av. Sist kvar vinner.',
    type: 'endurance',
    submissionMode: 'physical',
  },
]

export const newYearChallenges: Challenge[] = raw.map((c, i) => ({
  ...c,
  id: `ny-${String(i + 1).padStart(3, '0')}`,
  onlyDeck: 'newyear',
  timeLimitSeconds: defaultTimer(c.type, c.submissionMode),
}))
