/** Things the desert seems to say. Add or change lines freely: one is drawn at a time, and none returns until all of its kind have been seen. */
export const LINES = {
  any: [
    'The desert remembers every step.', 'The deep desert keeps its own counsel.', 'The sands have their own rhythm.',
    'Walk as if the ground were asleep.', 'Every dune is on its way somewhere.', 'Nothing here is empty. It is only waiting.', 'Thirst is a patient teacher.',
    'The horizon moves when you do.', 'What the wind writes, the wind reads once.', 'You are the only thing here in a hurry.', 'Carry little. Waste nothing. Listen.',
    'Water is a promise. Shade is a gift.', 'The oldest roads leave no mark.', 'Sand forgives the foot and forgets it.', 'A mirage is the desert dreaming of the sea.',
    'Those who knew this place gave it no name.', 'Under the sand, more sand. Under that, something else.', 'Silence has a weight. Here you can feel it.',
  ],
  day: ['Noon belongs to no one.', 'Keep your shadow close. It is the only shade that follows.', 'Light is the first thing the desert takes from you.', 'The sun counts slowly, and never loses count.', 'Heat is only the ground remembering the sky.', 'Nothing casts a long shadow at noon.', 'Far off, the air is pretending to be water.'],
  dusk: ['The dunes give back the day a little at a time.', 'Between two lights, the sand tells the truth.', 'This is the hour when old travellers stopped talking.', 'The light is leaving. It does this every day, and still.', 'Long shadows, long thoughts.'],
  night: ['Two moons, and still so much dark.', 'The cold comes up out of the ground like a memory.', 'By night the desert breathes out.', 'The stars were here before the sand. They are not impressed.', 'What sleeps by day is awake now.', 'Walk softly. Sound goes further in the cold.'],
  storm: ['Lower your eyes. Let it pass over you.', 'The wind is not angry. It is only large.', 'Stand still long enough and you become a dune.', 'Every storm is a desert changing its mind.'],
  after: ['The sand lies smooth, as if no one had ever come.', 'It is over. Nothing is where it was.'],
  stirred: ['It heard you.', 'Something below has turned its head.', 'Some doors are knocked on only once.'],
};

/** Chooses when to speak: seldom, only on the move, and never over something that matters more. */
export class Verses {
  constructor(show, random = Math.random) { this.show = show; this.random = random; this.bags = {}; this.wait = 22; this.walked = 0; this.stormed = 0; }
  #draw(kind) { let bag = this.bags[kind]; if (!bag?.length) { bag = this.bags[kind] = [...LINES[kind]]; for (let i = bag.length - 1; i > 0; i--) { const j = Math.floor(this.random() * (i + 1)); [bag[i], bag[j]] = [bag[j], bag[i]]; } if (bag.length > 1 && bag[bag.length - 1] === this.last) bag.unshift(bag.pop()); } return (this.last = bag.pop()); }
  update(dt, { moving, busy, night, low, storm, attention }) {
    this.stormed = storm > 0.6 ? 1 : Math.max(0, this.stormed - dt / 60); if (moving) this.walked += dt; else this.walked = Math.max(0, this.walked - dt * 0.5);
    this.wait -= dt; if (this.wait > 0 || busy || !moving || this.walked < 6) return;
    const r = this.random(), kind = storm > 0.35 ? 'storm' : this.stormed > 0 && storm < 0.05 ? 'after' : attention > 0.3 && r < 0.8 ? 'stirred' : r < 0.32 ? (low > 0.5 ? 'dusk' : night > 0.6 ? 'night' : 'day') : 'any';
    if (kind === 'after') this.stormed = 0; this.show(this.#draw(kind)); this.wait = 55 + this.random() * 60;
  }
}
