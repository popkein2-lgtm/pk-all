// Pure TypeScript curated entertainment directory (Rwanda • Africa • Global)
// Used server-side for priority content scheduling and gaming/sports spotlights.

export interface DlsPlayerEntry {
  rank: number;
  name: string;
  position: string;
  country: string;
  ovr: number;
  speed: number;
  acceleration: number;
  shooting: number;
  control: number;
  passing: number;
  strength: number;
  note: string;
}

export interface DlsFormationBuild {
  formation: string;
  style: string;
  lineup: string;
  gamePlan: string;
}

export interface GameTrailerPriority {
  rank: number;
  title: string;
  coverage: string;
  headline?: boolean;
  platforms?: string;
  ratingNotice?: string;
}

// Approved Rwandan translator movie source domains (server-side only — never shown publicly)
export const APPROVED_RWANDA_MOVIE_HOSTS = [
  'paterofirms.xyz',
  'paterofilms.xyz',
  'rebamovie.com',
  'rebamovies.com',
  'agasobanuyenow.com',
  'oshakur.com',
  'oshakuru.com',
  'oshakuru.rw',
  'oshakulfilms.com',
  'oshakulfirms.com',
] as const;

export const DEFAULT_RWANDA_MOVIE_FEEDS: Array<{
  id: string;
  label: string;
  url: string;
}> = [
  { id: 'rw-paterofirms-http', label: 'RW Agasobanuye Feed PateroFirms', url: 'http://paterofirms.xyz/feed/' },
  { id: 'rw-paterofirms', label: 'RW Agasobanuye Feed PateroFirms HTTPS', url: 'https://paterofirms.xyz/feed/' },
  { id: 'rw-rebamovie', label: 'RW Agasobanuye Feed RebaMovie', url: 'https://www.rebamovie.com/feed/' },
  { id: 'rw-agasobanuyenow', label: 'RW Agasobanuye Feed AgasobanuyeNow', url: 'https://agasobanuyenow.com/feed/' },
  { id: 'rw-oshakur', label: 'RW Agasobanuye Feed Oshakur', url: 'https://www.oshakur.com/feed/' },
  { id: 'rw-rebamovies', label: 'RW Agasobanuye Feed RebaMovies', url: 'https://rebamovies.com/feed/' },
  { id: 'rw-paterofilms', label: 'RW Agasobanuye Feed PateroFilms', url: 'https://paterofilms.xyz/feed/' },
  { id: 'rw-oshakuru', label: 'RW Agasobanuye Feed Oshakuru', url: 'https://oshakuru.com/feed/' },
  { id: 'rw-oshakulfilms', label: 'RW Agasobanuye Feed OshakulFilms', url: 'https://oshakulfilms.com/feed/' },
  { id: 'rw-oshakulfirms', label: 'RW Agasobanuye Feed OshakulFirms', url: 'https://oshakulfirms.com/feed/' },
];

export function isApprovedRwandaMovieHost(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    return APPROVED_RWANDA_MOVIE_HOSTS.some(
      (allowed) => host === allowed || host.endsWith(`.${allowed}`)
    );
  } catch {
    return false;
  }
}

// Section 1: 36 Kinyarwanda Movie Translators (Agasobanuye)
export const HYPERFOCUS_RWANDA_TRANSLATORS: string[] = [
  'Rocky Kimomo',
  'Sankara Da Premier',
  'Gaheza Simba',
  'B The Great',
  'Hakim',
  'Savimbi',
  'Sikov',
  'Master P',
  'Junior Giti',
  'PK Sound',
  'Perfect',
  'Steppin',
  'Yanga',
  'Dylan Kabaka',
  'Mr Fire',
  'Fey',
  'Senior Kwifarashi',
  'Chappa Uno',
  'Siniya Kwifarashi',
  'Professor',
  'Ambassador',
  'Didier',
  'Eric Pro',
  'Jascov',
  'Be The Great',
  'DK',
  'Fred',
  'Genius',
  'Jovi',
  'Kim',
  'King Jonathan',
  'Lucky Blessedman',
  'Six',
  'Kappo Kirimbuzi',
  'Mungeli',
  'Moses Legend',
];

// Section 2: 30 Rwanda & East African Content Creators
export const HYPERFOCUS_RWANDA_CREATORS: string[] = [
  'Miss Muyango',
  'Anita Pendo',
  'Phil Peter',
  'Alicia & Germaine',
  'Carine Usanase',
  'Sano Brown',
  'Divine Uwa',
  'Kigali Protocol',
  'Mugabo Julius',
  'Clapton Kibonge',
  'Ashton Small',
  'Soloba',
  'Jojo',
  'Nadia Nany',
  'Honey',
  'Gakweto',
  'DJ Pinky',
  'Sylvie Sugira',
  'Kagarara',
  'Ngabo Karegeya',
  'Rocky Kimomo',
  'Burikantu',
  'Buringuni',
  'Bitaman King',
  'Danizzo Official',
  'Derrick Again',
  'AG Promoter',
  'Ish Kevin',
  'Kivumbi King',
  'The Ben',
];

// Section 3: DLS 2026 Top 10 Players (Edition Dec 2026 — Van Dijk corrected to Netherlands)
export const DLS_2026_TOP_PLAYERS: DlsPlayerEntry[] = [
  { rank: 1, name: 'Kylian Mbappé', position: 'CF', country: 'France', ovr: 86, speed: 94, acceleration: 94, shooting: 94, control: 90, passing: 81, strength: 74, note: 'Elite pace, acceleration and finishing; devastating in transition.' },
  { rank: 2, name: 'Erling Haaland', position: 'CF', country: 'Norway', ovr: 86, speed: 93, acceleration: 80, shooting: 94, control: 82, passing: 74, strength: 93, note: 'Power striker; thrives on runs behind and direct service.' },
  { rank: 3, name: 'Ousmane Dembélé', position: 'CF', country: 'France', ovr: 86, speed: 89, acceleration: 93, shooting: 90, control: 92, passing: 90, strength: 62, note: 'Explosive dribbler; ideal in wide or inside-forward roles.' },
  { rank: 4, name: 'Harry Kane', position: 'CF', country: 'England', ovr: 86, speed: 75, acceleration: 70, shooting: 96, control: 87, passing: 88, strength: 91, note: 'Clinical finisher and link-up striker for possession play.' },
  { rank: 5, name: 'Jude Bellingham', position: 'AM', country: 'England', ovr: 85, speed: 78, acceleration: 77, shooting: 82, control: 87, passing: 85, strength: 77, note: 'Balanced attacking midfielder with stamina and box arrivals.' },
  { rank: 6, name: 'Pedri', position: 'CM', country: 'Spain', ovr: 85, speed: 75, acceleration: 85, shooting: 74, control: 90, passing: 91, strength: 70, note: 'Elite controller and passer; best orchestrating midfield tempo.' },
  { rank: 7, name: 'Mohamed Salah', position: 'RW', country: 'Egypt', ovr: 85, speed: 85, acceleration: 88, shooting: 90, control: 90, passing: 89, strength: 72, note: 'Left-footed scoring threat cutting inside from the right wing.' },
  { rank: 8, name: 'Rodri', position: 'DM', country: 'Spain', ovr: 85, speed: 74, acceleration: 67, shooting: 75, control: 87, passing: 89, strength: 88, note: 'Defensive midfield anchor with positioning, passing and tackling.' },
  { rank: 9, name: 'Virgil van Dijk', position: 'CB', country: 'Netherlands', ovr: 85, speed: 84, acceleration: 69, shooting: 57, control: 79, passing: 81, strength: 95, note: 'Commanding centre-back with elite strength and 94 tackling.' },
  { rank: 10, name: 'Gianluigi Donnarumma', position: 'GK', country: 'Italy', ovr: 85, speed: 59, acceleration: 55, shooting: 0, control: 61, passing: 64, strength: 67, note: 'Top goalkeeper pick; reported 83 GK reactions and 81 handling.' },
];

export const DLS_2026_FORMATIONS: DlsFormationBuild[] = [
  {
    formation: '4-3-3',
    style: 'Balanced / Fast Transition',
    lineup: 'GK Donnarumma · CB Van Dijk · DM Rodri · CMs Pedri & Bellingham · Wings Salah & Dembélé · CF Mbappé/Haaland',
    gamePlan: 'Use Mbappé for runs into space or Haaland as a physical central finisher. Keep Rodri shielding the back line.',
  },
  {
    formation: '4-2-3-1',
    style: 'Control / Online Stability',
    lineup: 'GK Donnarumma · CB Van Dijk · Pivot Rodri + Pedri · AM Bellingham · Wings Salah/Dembélé · ST Mbappé/Kane',
    gamePlan: 'Ideal for midfield control. Pick Kane for link-up combinations or Mbappé for rapid counter-attacks.',
  },
  {
    formation: '3-4-1-2',
    style: 'Direct Attack',
    lineup: 'Three strong CBs · Wing-backs with high stamina · Rodri + Pedri central · Bellingham AM · Mbappé + Haaland/Kane',
    gamePlan: 'Maximum central threat—ensure disciplined, fast wide defenders to cover transitions.',
  },
];

// Section 4: GTA VI Headline Update + Top 15 Game Trailers Priority Order
export const GTA_VI_HEADLINE = {
  title: 'Grand Theft Auto VI (GTA 6)',
  launchDate: '19 November 2026',
  platforms: 'PlayStation 5 & Xbox Series X|S',
  ratingNotice: 'Mature-rated title (18+)',
  note: 'Official console launch on PS5 and Xbox Series X|S. Features Trailer 1, Trailer 2, Extended Look, and Launch Trailer.',
  trailers: [
    { label: 'Launch Trailer', date: '15 October 2026', type: 'Launch Trailer' },
    { label: 'Extended Look', date: '27 August 2026', type: 'Extended Look' },
    { label: 'Trailer 2', date: '6 May 2025', type: 'Official Trailer' },
    { label: 'Trailer 1', date: '4 December 2023', type: 'Reveal Trailer' },
  ],
};

export const TOP_15_GAME_TRAILERS: GameTrailerPriority[] = [
  { rank: 1, title: 'Grand Theft Auto VI', coverage: 'Launch Trailer, Trailer 2, Extended Look & Trailer 1', headline: true, platforms: 'PS5 & Xbox Series X|S', ratingNotice: 'Mature (18+)' },
  { rank: 2, title: "Marvel's Wolverine", coverage: 'Official gameplay & story trailer' },
  { rank: 3, title: 'The Witcher 4', coverage: 'Cinematic reveal trailer' },
  { rank: 4, title: 'Ghost of Yōtei', coverage: 'Story trailer' },
  { rank: 5, title: 'Death Stranding 2: On the Beach', coverage: 'Launch trailer' },
  { rank: 6, title: 'Doom: The Dark Ages', coverage: 'Official trailer' },
  { rank: 7, title: 'Monster Hunter Wilds', coverage: 'Launch trailer' },
  { rank: 8, title: 'Fable', coverage: 'Gameplay trailer' },
  { rank: 9, title: 'Intergalactic: The Heretic Prophet', coverage: 'Reveal trailer' },
  { rank: 10, title: 'Saros', coverage: 'Reveal trailer' },
  { rank: 11, title: 'Control Resonant', coverage: 'Reveal trailer' },
  { rank: 12, title: 'Resident Evil Requiem', coverage: 'Reveal trailer' },
  { rank: 13, title: '007 First Light', coverage: 'Reveal trailer' },
  { rank: 14, title: 'Forza Horizon 6', coverage: 'Reveal trailer' },
  { rank: 15, title: 'Clair Obscur: Expedition 33', coverage: 'Reveal trailer' },
];

// Section 5: 30 Internationally Recognised Sports Stars
export const TOP_30_SPORTS_STARS: Array<{ name: string; sport: string; region: string }> = [
  { name: 'Lionel Messi', sport: 'Football', region: 'Global' },
  { name: 'Cristiano Ronaldo', sport: 'Football', region: 'Global' },
  { name: 'Kylian Mbappé', sport: 'Football', region: 'Global' },
  { name: 'Lamine Yamal', sport: 'Football', region: 'Global' },
  { name: 'Erling Haaland', sport: 'Football', region: 'Global' },
  { name: 'Vinícius Júnior', sport: 'Football', region: 'Global' },
  { name: 'Neymar Jr', sport: 'Football', region: 'Global' },
  { name: 'Mohamed Salah', sport: 'Football', region: 'Africa' },
  { name: 'Jude Bellingham', sport: 'Football', region: 'Global' },
  { name: 'Victor Osimhen', sport: 'Football', region: 'Africa' },
  { name: 'Sadio Mané', sport: 'Football', region: 'Africa' },
  { name: 'Victor Wembanyama', sport: 'Basketball', region: 'Global' },
  { name: 'LeBron James', sport: 'Basketball', region: 'Global' },
  { name: 'Stephen Curry', sport: 'Basketball', region: 'Global' },
  { name: 'Luka Dončić', sport: 'Basketball', region: 'Global' },
  { name: 'Nikola Jokić', sport: 'Basketball', region: 'Global' },
  { name: 'Shai Gilgeous-Alexander', sport: 'Basketball', region: 'Global' },
  { name: 'Giannis Antetokounmpo', sport: 'Basketball', region: 'Global' },
  { name: 'Serena Williams', sport: 'Tennis', region: 'Global' },
  { name: 'Coco Gauff', sport: 'Tennis', region: 'Global' },
  { name: 'Novak Djokovic', sport: 'Tennis', region: 'Global' },
  { name: 'Carlos Alcaraz', sport: 'Tennis', region: 'Global' },
  { name: 'Iga Świątek', sport: 'Tennis', region: 'Global' },
  { name: 'Aryna Sabalenka', sport: 'Tennis', region: 'Global' },
  { name: 'Max Verstappen', sport: 'Formula 1', region: 'Global' },
  { name: 'Lewis Hamilton', sport: 'Formula 1', region: 'Global' },
  { name: 'Mondo Duplantis', sport: 'Athletics', region: 'Global' },
  { name: 'Faith Kipyegon', sport: 'Athletics', region: 'Africa' },
  { name: 'Eliud Kipchoge', sport: 'Athletics', region: 'Africa' },
  { name: 'Shelly-Ann Fraser-Pryce', sport: 'Athletics', region: 'Global' },
];

// Section 6: Top 50 Movie Trailers (global discovery shortlist)
export const TOP_50_MOVIE_TRAILERS: string[] = [
  'The Devil Wears Prada 2',
  'Moana (2026)',
  'Lilo & Stitch (2025)',
  'The Fantastic Four: First Steps',
  'Toy Story 5',
  'Avatar: Fire and Ash',
  'Zootopia 2',
  'The Odyssey',
  'Michael',
  'Wicked: For Good',
  'F1 (2025)',
  'How to Train Your Dragon (2025)',
  'Superman (2025)',
  'Thunderbolts*',
  'Captain America: Brave New World',
  'Sinners',
  'Mufasa: The Lion King',
  'A Minecraft Movie',
  'Tron: Ares',
  'Gladiator II',
  'Dune: Part Two',
  'Deadpool & Wolverine',
  'Inside Out 2',
  'Mission: Impossible — Fallout',
  'John Wick: Chapter 4',
  'Black Panther',
  'Top Gun: Maverick',
  'Oppenheimer',
  'The Batman',
  'The Woman King',
];

// Section 7: Top 30 Rwandan Music Artists
export const TOP_30_RWANDA_ARTISTS: string[] = [
  'ELEMENT EleéeH',
  'Bruce Melodie',
  'Israel Mbonyi',
  'Meddy',
  'The Ben',
  'Starving Yet Full',
  'Vestine & Dorcas',
  'Andy Bumuntu',
  'Mike Kayihura',
  'Kevin Kade',
  'Chriss Eazy',
  'Kivumbi King',
  'Shaffy',
  'King James',
  'Ish Kevin',
  'Kenny Sol',
  'Papi Clever & Dorcas',
  'Davis D',
  'Eloi El',
  'Bwiza',
  'Christopher Muneza',
  'Yvan Buravan',
  'Zuba Ray',
  'Yampano',
  'KidFromKigali',
  'Utah Nice',
  'Shemi',
  'Nel Ngabo',
  'Ariel Wayz',
  'Amalon',
];

// Section 8: Trending Rwanda & African Songs
export const TRENDING_RWANDA_AFRICA_SONGS: Array<{
  title: string;
  artist: string;
  country: string;
}> = [
  { title: 'AYAYAAH', artist: 'ELEMENT EleéeH ft Bien & Joshua Baraka', country: 'Rwanda' },
  { title: 'Pom Pom', artist: 'Bruce Melodie ft Diamond Platnumz & Brown Joel', country: 'Rwanda' },
  { title: 'Inshallah', artist: 'The Ben', country: 'Rwanda' },
  { title: 'Godzilla', artist: 'Kenny Sol', country: 'Rwanda' },
  { title: 'Yampayinka', artist: 'Kirikou Akili ft Kivumbi King', country: 'Rwanda' },
  { title: 'Urare', artist: 'Titi Brown & Peace Jolis', country: 'Rwanda' },
  { title: 'Extra Stamina', artist: 'Diez Dola', country: 'Rwanda' },
  { title: 'ONIVA', artist: 'Diez Dola & The Ben', country: 'Rwanda' },
  { title: 'My Dear', artist: 'ELEMENT EleéeH', country: 'Rwanda' },
  { title: 'Capable', artist: 'Utah Nice', country: 'Rwanda' },
  { title: 'So Close', artist: 'Kevin Kade', country: 'Rwanda' },
  { title: 'Irya', artist: 'Bruce Melodie', country: 'Rwanda' },
  { title: 'Ninde', artist: 'Shaffy & ELEMENT EleéeH', country: 'Rwanda' },
  { title: 'My Mind', artist: 'Utah Nice & Chriss Eazy', country: 'Rwanda' },
  { title: 'Wakanaka', artist: 'Chriss Eazy & King James', country: 'Rwanda' },
  { title: 'Come On', artist: 'Mike Kayihura', country: 'Rwanda' },
  { title: 'Détail', artist: 'Bruce Melodie', country: 'Rwanda' },
  { title: 'Ntaribi', artist: 'Juno Kizigenza', country: 'Rwanda' },
  { title: 'MAASO', artist: 'ELEMENT EleéeH', country: 'Rwanda' },
  { title: 'Ituze', artist: 'Kivumbi King', country: 'Rwanda' },
  { title: 'Forgiveness', artist: 'Asake', country: 'Nigeria' },
  { title: 'Raindance', artist: 'Dave ft Tems', country: 'Nigeria' },
  { title: 'Abantwana Bakho', artist: 'DJ Maphorisa, Xduppy & Kabza De Small', country: 'South Africa' },
  { title: 'Tshwala Bam', artist: 'TitoM & Yuppe ft S.N.E', country: 'South Africa' },
  { title: 'Water', artist: 'Tyla', country: 'South Africa' },
  { title: 'Unavailable', artist: 'Davido', country: 'Nigeria' },
  { title: 'Love Me JeJe', artist: 'Tems', country: 'Nigeria' },
  { title: 'Ozeba', artist: 'Rema', country: 'Nigeria' },
  { title: 'Komasava', artist: 'Diamond Platnumz', country: 'Tanzania' },
  { title: 'People', artist: 'Libianca', country: 'Cameroon' },
];

// Section 9: 30 Comedians — Rwanda & Africa
export const HYPERFOCUS_COMEDIANS: Array<{ name: string; country: string; sound: string }> = [
  { name: 'Babu Joe', country: 'Rwanda', sound: 'Kigali Comedy Laugh Track' },
  { name: 'Michael Sengazi', country: 'Rwanda', sound: 'Live Standup Crowd Pop' },
  { name: 'Patrick Rusine', country: 'Rwanda', sound: 'Funny Laugh Track Remix' },
  { name: 'Herve Kimenyi', country: 'Rwanda', sound: 'Viral Oh No Comedy Sound' },
  { name: 'Muhinde', country: 'Rwanda', sound: 'Cartoon Slip & Boing SFX' },
  { name: 'Arnold Mutara', country: 'Rwanda', sound: 'Record Scratch Freeze Sound' },
  { name: 'Fally Merci', country: 'Rwanda', sound: 'Kigali Standup Applause' },
  { name: 'Clapton Kibonge', country: 'Rwanda', sound: 'Classic Skit Drum Drop' },
  { name: 'Arthur Nkusi', country: 'Rwanda', sound: 'Nkombozi & Arthur Laugh Hit' },
  { name: 'Mico The Best', country: 'Rwanda', sound: 'Upbeat Comedy Beat' },
  { name: 'Nkombozi', country: 'Rwanda', sound: 'Viral Kigali Reaction SFX' },
  { name: 'Kigingi', country: 'Burundi', sound: 'East Africa Comedy Crowd' },
  { name: 'Patrick Salvador', country: 'Uganda', sound: 'Kampala Standup Roar' },
  { name: 'Teacher Mpamire', country: 'Uganda', sound: 'Classroom Comedy Bell' },
  { name: 'Dr Hillary Okello', country: 'Uganda', sound: 'Punchline Drum Hit' },
  { name: 'Professor Hamo', country: 'Kenya', sound: 'Nairobi Crowd Laugh' },
  { name: 'Doug Mutai', country: 'Kenya', sound: 'Funny Skit Sting' },
  { name: 'Eddie Butita', country: 'Kenya', sound: 'Matatu Comedy Drop' },
  { name: 'Basketmouth', country: 'Nigeria', sound: 'Lagos Standup Cheer' },
  { name: 'Bovi', country: 'Nigeria', sound: 'Viral Punchline Beat' },
  { name: 'AY Makun', country: 'Nigeria', sound: 'Comedy Festival Applause' },
  { name: 'Sabinus', country: 'Nigeria', sound: 'Something Hooge Reaction SFX' },
  { name: 'Broda Shaggi', country: 'Nigeria', sound: 'High-Energy Comedy Shout' },
  { name: 'Taaooma', country: 'Nigeria', sound: 'African Parent Slap SFX' },
  { name: 'Mr Macaroni', country: 'Nigeria', sound: 'Ooin Dramatic Sting' },
  { name: 'Trevor Noah', country: 'South Africa', sound: 'Global Standup Cheer' },
];
