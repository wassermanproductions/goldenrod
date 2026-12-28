/**
 * A small book of character names. The lists were written for Goldenrod from names in everyday use;
 * they come from no other collection and are covered by the app's own license.
 */
export type NameKind = 'she' | 'he' | 'any'
export interface Origin { id: string; label: string; she: string[]; he: string[]; any: string[]; last: string[] }
const O = (id: string, label: string, she: string, he: string, any: string, last: string): Origin =>
  ({ id, label, she: she.split(' '), he: he.split(' '), any: any.split(' '), last: last.split(' ').map(x => x.replace('_', ' ')) })

export const ORIGINS: Origin[] = [
  O('english', 'English', 'Abigail Alice Beatrice Charlotte Daisy Dorothy Edith Eleanor Florence Georgia Harriet Ivy Judith Lucy Mabel Nancy Olive Penelope Rosalind Sylvia Tabitha Ursula Violet Winifred',
    'Adam Albert Benjamin Clive Edmund Frederick George Henry Isaac Jack Lewis Miles Nathaniel Oliver Percy Ralph Samuel Theodore Victor Walter',
    'Ashley Avery Blake Charlie Drew Emerson Frankie Jordan Kit Morgan Quinn Robin Sidney Taylor',
    'Archer Bell Carter Dawson Ellis Fletcher Graves Harper Ingram Jarvis Knight Lane Mercer North Osborne Parker Reed Shaw Thorne Underwood Vance Whitlock Yates'),
  O('celtic', 'Irish, Scottish and Welsh', 'Aileen Bridget Bronwen Ciara Deirdre Eilidh Fiona Gwen Isla Kathleen Maeve Megan Nora Orla Rhiannon Sinead Una',
    'Aidan Angus Brendan Callum Declan Dylan Eamon Ewan Finn Gareth Hamish Iain Kieran Liam Malcolm Niall Owen Padraig Rhys Seamus',
    'Casey Kerry Rory Rowan Shea Tegan', 'Boyle Byrne Campbell Doyle Evans Fraser Gallagher Hughes Keane Lynch MacLeod Morgan Murray Nolan O’Brien Powell Quinn Reilly Sinclair Tierney Vaughan Wallace'),
  O('french', 'French', 'Adele Brigitte Camille Delphine Elise Fleur Genevieve Helene Isabelle Juliette Louise Margot Noemie Odette Pauline Simone Therese Vivienne Yvette',
    'Antoine Bastien Christophe Didier Etienne Fabrice Gaston Henri Jacques Laurent Marcel Nicolas Olivier Pascal Remy Sebastien Thierry Yves',
    'Dominique Maxime Sacha', 'Allard Beaumont Chevalier Dubois Fontaine Girard Joubert Lambert Marchand Moreau Perrin Renaud Rousseau Tessier Vasseur'),
  O('german', 'German and Dutch', 'Anneke Birgit Clara Dagmar Elke Frieda Greta Hannelore Ilse Katrin Liesel Marlene Petra Saskia Ute',
    'Anton Bernd Conrad Dieter Emil Florian Gunther Hans Jurgen Klaus Lukas Matthias Otto Pieter Rutger Stefan Ulrich Willem',
    'Jule Kai Luca Toni', 'Bauer Brandt de_Vries Eckhart Fischer Hartmann Jansen Keller Lehmann Meijer Neumann Richter Schreiber Vogel Weber Ziegler'),
  O('nordic', 'Nordic', 'Agneta Astrid Birgitta Dagny Elin Freya Greta Helga Ingrid Kirsten Liv Maren Oona Runa Sigrid Solveig Tove',
    'Anders Bjorn Casper Einar Eskil Frode Gunnar Henrik Ivar Jens Lars Magnus Nils Oskar Rasmus Sven Torsten',
    'Alex Kim Robin Tore', 'Aalto Berg Dahl Eriksen Falk Gustafsson Halvorsen Iversen Jokinen Karlsson Lindqvist Mortensen Nyberg Olsen Rask Sorensen Virtanen'),
  O('italian', 'Italian and Greek', 'Allegra Bianca Chiara Daphne Eleni Francesca Giulia Ilaria Katerina Lucia Marta Ornella Paola Rosa Sofia Thalia Vittoria',
    'Alessandro Bruno Carlo Dimitris Enzo Fabio Giorgos Leonardo Marco Nico Orlando Paolo Renzo Stavros Tommaso Vito Yannis',
    'Andrea Elia Gabriele', 'Amato Bellini Conti Demetriou Esposito Ferrara Galanis Lombardi Marchetti Nikolaidis Orsini Pappas Ricci Santoro Vassos Vitale'),
  O('spanish', 'Spanish and Portuguese', 'Alma Beatriz Carmen Dolores Elena Fernanda Graciela Ines Joana Lourdes Marisol Natalia Paloma Rocio Soledad Teresa Valentina Ximena',
    'Alejandro Bernardo Cesar Diego Emilio Felipe Gustavo Hector Ignacio Joaquim Lorenzo Mateo Nuno Octavio Rafael Santiago Tiago Vicente',
    'Cruz Guadalupe Noa Rio', 'Almeida Barros Castillo Delgado Espinosa Figueroa Guerrero Herrera Ibarra Medina Navarro Ortega Pereira Quintero Rojas Salazar Teixeira Vargas'),
  O('slavic', 'Slavic', 'Agnieszka Bozena Darya Ewa Galina Hana Irina Jana Katya Ludmila Milena Nadia Oksana Polina Svetlana Tatiana Vesna Zofia',
    'Alexei Boris Casimir Dmitri Filip Goran Igor Jakub Konstantin Lech Milos Nikolai Oleg Pavel Radek Stanislav Tomasz Viktor Yuri',
    'Misha Nikita Sasha Vanja', 'Baran Cerny Dragic Fedorov Horvat Ivanova Kovac Lis Markovic Novak Orlov Petrenko Romanenko Sokolov Tesar Volkov Wojcik Zelenko'),
  O('african', 'African', 'Abeni Adaeze Amahle Chiamaka Efua Folake Hawa Imani Kezia Lindiwe Makena Nkechi Oluchi Ruth Selam Thandiwe Wanjiru Yaa Zola',
    'Abebe Babatunde Chidi Dawit Emeka Farai Gikonyo Jabari Kofi Kwame Lwazi Mandla Nnamdi Obinna Sekou Tendai Themba Uche Yaw',
    'Amari Ayo Chi Tumelo', 'Abara Adeyemi Bekele Boateng Diallo Eze Gathoni Kamau Khumalo Mensah Moyo Ndiaye Nkosi Okafor Okonkwo Sesay Tadesse Wekesa Zulu'),
  O('mideast', 'Middle Eastern', 'Amira Banu Dalia Elif Farah Hadas Inbal Jamila Layla Maryam Naomi Parisa Rania Salma Shirin Tamar Yasmin Zahra',
    'Ahmed Amir Bashir Cyrus Darius Eitan Farid Hassan Ibrahim Jamal Kareem Levent Mustafa Nadir Omar Reza Samir Tariq Yusuf Ziv',
    'Deniz Noor Noam Shai', 'Aksoy Aziz Barzani Cohen Darwish Farahani Ghorbani Haddad Jaber Karimi Khoury Levy Mansour Nasser Peretz Rahimi Sabbagh Yilmaz Zaman'),
  O('southasian', 'South Asian', 'Anjali Bhavna Chandni Deepa Esha Fatima Gita Indira Jaya Kavita Lakshmi Meera Nisha Pooja Radha Shreya Uma Vidya Zara',
    'Aditya Arjun Bilal Chetan Dev Farhan Gopal Harish Imran Jai Karthik Lalit Mohan Nikhil Pranav Rajesh Sanjay Tarun Vikram Zain',
    'Kiran Noor Sasha Simran', 'Agarwal Banerjee Chaudhry Das Fernando Ghosh Hussain Iyer Joshi Kapoor Khan Mehta Nair Patel Qureshi Rao Sharma Thapa Verma'),
  O('eastasian', 'East Asian', 'Akiko Bora Chau Eun-ji Fumiko Haruka Hui Jia Keiko Lan Linh Mei Michiko Naoko Qing Seo-yeon Thuy Xiu Yuki',
    'Akira Bao Chen Dae-jung Duc Eiji Feng Hiroshi Hung Jin Jun Kenji Minh Quang Ryo Sung-min Takeshi Tuan Wei Yong',
    'Haru Hikaru Ji-woo Kim Min Ren Sora Xin', 'Chang Choi Dang Fujita Han Huang Inoue Kang Kim Li Mori Nakamura Ngo Nguyen Park Sato Tanaka Tran Wang Yamada Zhou'),
]

export interface NameFilter { kind: NameKind | 'all'; origin: string | 'all'; /** First letter, or empty. */ first: string; last: string; part: 'full' | 'first' | 'last' }
export interface FoundName { name: string; origin: string }

/** The letter a name is filed under, whatever its accent or apostrophe. */
export const initial = (name: string) => name.normalize('NFD').replace(/[^\p{L}]/gu, '').charAt(0).toUpperCase()
/** A small repeatable shuffle, so a list stays put until the writer asks for another. */
function random(seed: number) {
  let s = seed >>> 0
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
}
function shuffle<T>(list: T[], next: () => number): T[] {
  const out = [...list]
  for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(next() * (i + 1)); [out[i], out[j]] = [out[j], out[i]] }
  return out
}

/** Names that fit the filter. First and last names always come from the same origin; each is used as evenly as the lists allow. */
export function findNames(f: NameFilter, seed = 1, count = 24): FoundName[] {
  const next = random(seed), out: FoundName[] = [], seen = new Set<string>()
  const origins = ORIGINS.filter(o => f.origin === 'all' || o.id === f.origin).map(o => ({
    label: o.label,
    first: shuffle([...(f.kind === 'she' || f.kind === 'all' ? o.she : []), ...(f.kind === 'he' || f.kind === 'all' ? o.he : []), ...o.any].filter(n => !f.first || initial(n) === f.first), next),
    last: shuffle(o.last.filter(n => !f.last || initial(n) === f.last), next),
  })).filter(o => (f.part === 'last' || o.first.length) && (f.part === 'first' || o.last.length))
  // Round after round, one name from each origin. Shifting the pairs reaches every combination once.
  for (let round = 0, live = true; live && out.length < count; round++) {
    live = false
    for (const o of shuffle(origins, next)) {
      const i = round % (o.first.length || 1), lap = Math.floor(round / (o.first.length || 1))
      const name = f.part === 'first' ? o.first[round] : f.part === 'last' ? o.last[round] : lap < o.last.length ? `${o.first[i]} ${o.last[(i + lap) % o.last.length]}` : undefined
      if (!name) continue
      live = true
      if (seen.has(name) || out.length === count) continue
      seen.add(name)
      out.push({ name, origin: o.label })
    }
  }
  return out
}
