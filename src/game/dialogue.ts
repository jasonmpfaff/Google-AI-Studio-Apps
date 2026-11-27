import type { AircraftId, MissionType, WeatherCondition } from './types';

export const MAYA_PORTRAIT_URL = '/src/assets/images/maya_gritty_portrait_1795731115836.jpg';

export type DialogueEffect =
  | { kind: 'bond'; delta: number }
  | { kind: 'preview_aircraft'; aircraftId: AircraftId }
  | {
      kind: 'steal_and_takeoff';
      aircraftId: AircraftId;
      stolen: boolean;
      heatStars: number;
      heistCash: number;
      autoMission?: MissionType;
      takeoffLine: string;
    }
  | { kind: 'jam_wanted' }
  | { kind: 'boost_morale' }
  | { kind: 'start_mission'; mission: MissionType }
  | { kind: 'return_tarmac' }
  | { kind: 'close' };

export interface DialogueChoice {
  id: string;
  label: string;
  tag?: string;
  nextNodeId?: string;
  effects?: DialogueEffect[];
}

export interface DialogueNode {
  id: string;
  speaker: string;
  mood: string;
  text: string;
  choices: DialogueChoice[];
}

export const TARMAC_NODES: Record<string, DialogueNode> = {
  intro: {
    id: 'intro',
    speaker: 'Maya Vega',
    mood: 'Cutting the Perimeter Lock',
    text: "Tower's half-asleep and half the cartel's fleet is sitting wide open on Runway 27. Quit stalling—we pulling a real score tonight or you losing your nerve?",
    choices: [
      {
        id: 'flirt_ready',
        label: '"You know I don\'t blink with you riding shotgun."',
        tag: '+Bond',
        nextNodeId: 'flirt_reply',
        effects: [{ kind: 'bond', delta: 12 }],
      },
      {
        id: 'ask_security',
        label: '"How hot is Hangar 3 right now?"',
        nextNodeId: 'security_brief',
        effects: [{ kind: 'bond', delta: 5 }],
      },
      {
        id: 'pick_plane',
        label: '"Cut the talk. Show me what we\'re ripping."',
        tag: 'Pick Plane',
        nextNodeId: 'choose_heist',
      },
    ],
  },

  flirt_reply: {
    id: 'flirt_reply',
    speaker: 'Maya Vega',
    mood: 'Smirking Cold',
    text: "Save the smooth lines for when we're outrunning choppers. Clip the bridge again like last Friday and I'm taking the stick. Loud military iron, or something slick?",
    choices: [
      {
        id: 'go_loud',
        label: '"Go loud. Rip the Hydra-X Fighter out of Hangar 3."',
        tag: '2★ Heist',
        nextNodeId: 'confirm_hydra',
        effects: [
          { kind: 'preview_aircraft', aircraftId: 'hydra' },
          { kind: 'bond', delta: 8 },
        ],
      },
      {
        id: 'go_stunt',
        label: '"Fast and dirty. Swipe that yellow Stunt Mallard."',
        tag: 'Clean',
        nextNodeId: 'confirm_mallard',
        effects: [
          { kind: 'preview_aircraft', aircraftId: 'maverick' },
          { kind: 'bond', delta: 6 },
        ],
      },
      {
        id: 'see_all',
        label: '"Let me eyeball every bird on this strip first."',
        nextNodeId: 'choose_heist',
      },
    ],
  },

  security_brief: {
    id: 'security_brief',
    speaker: 'Maya Vega',
    mood: 'Scanning Police Freqs',
    text: "LSPD's got a gunship crawling the bay, and Fort Solara's radar is itchy up north. Touch that Hydra-X and the whole county lights up. Take the Dodo if you want a nap.",
    choices: [
      {
        id: 'trust_maya',
        label: '"Pop the ignition while I watch the tower."',
        tag: '+Bond',
        nextNodeId: 'hotwire_plan',
        effects: [{ kind: 'bond', delta: 10 }],
      },
      {
        id: 'pick_now',
        label: '"Good enough. Let\'s pick our getaway bird."',
        nextNodeId: 'choose_heist',
      },
    ],
  },

  hotwire_plan: {
    id: 'hotwire_plan',
    speaker: 'Maya Vega',
    mood: 'Knife Between Teeth',
    text: "Three seconds with a bypass rig and she's ours. You just bury the throttle down Runway 27 and yank us off the concrete before the sirens box us in.",
    choices: [
      {
        id: 'to_picker',
        label: '"Done. Pick our plane."',
        nextNodeId: 'choose_heist',
      },
    ],
  },

  choose_heist: {
    id: 'choose_heist',
    speaker: 'Maya Vega',
    mood: 'Scanning Runway 27',
    text: "Four birds fueled up and begging to go missing. Point at one and I'll crack the canopy.",
    choices: [
      {
        id: 'opt_hydra',
        label: 'Steal the Hydra-X Strike Jet',
        tag: '2★ Heat · +$1,000',
        nextNodeId: 'confirm_hydra',
        effects: [{ kind: 'preview_aircraft', aircraftId: 'hydra' }],
      },
      {
        id: 'opt_hauler',
        label: 'Boost the Titan Smuggler Hauler',
        tag: '1★ Heat · Air-Drop',
        nextNodeId: 'confirm_hauler',
        effects: [{ kind: 'preview_aircraft', aircraftId: 'hauler' }],
      },
      {
        id: 'opt_mallard',
        label: 'Swipe the Stunt Mallard Racer',
        tag: '0★ · Stunt Ready',
        nextNodeId: 'confirm_mallard',
        effects: [{ kind: 'preview_aircraft', aircraftId: 'maverick' }],
      },
      {
        id: 'opt_dodo',
        label: 'Take the Dodo Bush Plane',
        tag: '0★ · Low Heat',
        nextNodeId: 'confirm_dodo',
        effects: [{ kind: 'preview_aircraft', aircraftId: 'dodo' }],
      },
    ],
  },

  confirm_hydra: {
    id: 'confirm_hydra',
    speaker: 'Maya Vega',
    mood: 'Adrenaline Wired',
    text: "Stolen military Hydra-X—twin afterburners, live missiles. Second I pop this glass, LSPD scrambles everything they've got. Now you're speaking my language.",
    choices: [
      {
        id: 'steal_hydra_go',
        label: '"Crack it! Steal the Hydra-X & Burn Runway 27!"',
        tag: 'Launch Heist',
        effects: [
          { kind: 'bond', delta: 10 },
          {
            kind: 'steal_and_takeoff',
            aircraftId: 'hydra',
            stolen: true,
            heatStars: 2,
            heistCash: 1000,
            takeoffLine: "Sirens are screaming! Bury the throttle and rip us off this strip before the choppers pin us down!",
          },
        ],
      },
      {
        id: 'back_picker_1',
        label: '"Hold up—show me the other birds."',
        nextNodeId: 'choose_heist',
      },
    ],
  },

  confirm_hauler: {
    id: 'confirm_hauler',
    speaker: 'Maya Vega',
    mood: 'Wicked Smirk',
    text: "Cartel's armored Titan Hauler. Double payout on Smuggler Air-Drops—and their dock rats will call the pigs the second our wheels roll. Worth every cent.",
    choices: [
      {
        id: 'steal_hauler_go',
        label: '"Hotwire it! Rip the Hauler & Hit the Air-Drop!"',
        tag: 'Launch Heist',
        effects: [
          { kind: 'bond', delta: 8 },
          {
            kind: 'steal_and_takeoff',
            aircraftId: 'hauler',
            stolen: true,
            heatStars: 1,
            heistCash: 600,
            autoMission: 'smuggler_drop',
            takeoffLine: "Ignition's jumped! Slam it down Runway 27—we're jacking the cartel's drop at the Port!",
          },
        ],
      },
      {
        id: 'back_picker_2',
        label: '"Let me check the other planes."',
        nextNodeId: 'choose_heist',
      },
    ],
  },

  confirm_mallard: {
    id: 'confirm_mallard',
    speaker: 'Maya Vega',
    mood: 'Cocky Grin',
    text: "Stunt Mallard—razor-twitchy and mean enough to shave skyscraper glass. I lifted the keys off the dispatcher's desk. Let's go give downtown a heart attack.",
    choices: [
      {
        id: 'take_mallard_free',
        label: '"Strap in! Tear off into Free Roam."',
        tag: 'Take Off',
        effects: [
          { kind: 'bond', delta: 8 },
          {
            kind: 'steal_and_takeoff',
            aircraftId: 'maverick',
            stolen: true,
            heatStars: 0,
            heistCash: 250,
            takeoffLine: "Canopy's locked, radio's cranked! Floor it down Runway 27 and don't fly like a tourist!",
          },
        ],
      },
      {
        id: 'take_mallard_stunt',
        label: '"Take off straight into the Stunt Ring Circuit!"',
        tag: 'Stunt Mission',
        effects: [
          { kind: 'bond', delta: 10 },
          {
            kind: 'steal_and_takeoff',
            aircraftId: 'maverick',
            stolen: true,
            heatStars: 0,
            heistCash: 250,
            autoMission: 'stunt_rings',
            takeoffLine: "Stunt rings are hot across the bay! Punch it down the concrete and pull hard at V1!",
          },
        ],
      },
      {
        id: 'back_picker_3',
        label: '"Check the other planes first."',
        nextNodeId: 'choose_heist',
      },
    ],
  },

  confirm_dodo: {
    id: 'confirm_dodo',
    speaker: 'Maya Vega',
    mood: 'Raising an Eyebrow',
    text: "Seriously? The Dodo Cub? Fine—zero heat, low profile, and tight enough to thread under the bridge. Just don't bore me to death up there.",
    choices: [
      {
        id: 'take_dodo_go',
        label: '"Get in, Maya. Watch how I fly it."',
        tag: 'Take Off',
        effects: [
          { kind: 'bond', delta: 12 },
          {
            kind: 'steal_and_takeoff',
            aircraftId: 'dodo',
            stolen: false,
            heatStars: 0,
            heistCash: 0,
            takeoffLine: "Playing it quiet tonight, huh? Alright, crank it down Runway 27 and prove me wrong.",
          },
        ],
      },
      {
        id: 'back_picker_4',
        label: '"Forget that—let\'s steal something meaner."',
        nextNodeId: 'choose_heist',
      },
    ],
  },
};

export interface InFlightContext {
  wantedLevel: number;
  bond: number;
  weather: WeatherCondition;
  aircraftName: string;
  stuntsCompleted: number;
  cash: number;
}

export function buildInFlightNode(ctx: InFlightContext): DialogueNode {
  const mood =
    ctx.wantedLevel >= 3
      ? 'Hot Pursuit · Scanning Six'
      : ctx.weather === 'light_rain'
        ? 'Storm Glass · Low Visibility'
        : 'Cockpit Headset · Ch 09';

  const text =
    ctx.wantedLevel >= 3
      ? `${ctx.wantedLevel} stars screaming on the scanner in this ${ctx.aircraftName}! Want me to fry their transponder or are we fighting through?`
      : ctx.weather === 'light_rain'
        ? "Rain hammering the glass and the city neon bleeding underneath us. Call the next hit, pilot."
        : ctx.stuntsCompleted > 0
          ? `Sitting on $${ctx.cash.toLocaleString()} and you still fly like you've got a death wish. What's next?`
          : `Comms hot, tanks full in the ${ctx.aircraftName}. Don't waste fuel—what's the play?`;

  const choices: DialogueChoice[] = [];

  if (ctx.wantedLevel > 0) {
    choices.push({
      id: 'maya_jam',
      label: '"Fry their transponder—drop some heat!"',
      tag: '-1 ★ Heat',
      effects: [{ kind: 'jam_wanted' }, { kind: 'bond', delta: 6 }, { kind: 'close' }],
    });
  } else {
    choices.push({
      id: 'maya_flirt_air',
      label: '"You and me tearing up this skyline—nothing better."',
      tag: '+Bond & Boost',
      effects: [{ kind: 'bond', delta: 10 }, { kind: 'boost_morale' }, { kind: 'close' }],
    });
  }

  choices.push({
    id: 'maya_mission_stunt',
    label: '"Light up the Stunt Rings—watch this."',
    tag: 'Mission',
    effects: [{ kind: 'start_mission', mission: 'stunt_rings' }, { kind: 'bond', delta: 4 }, { kind: 'close' }],
  });

  choices.push({
    id: 'maya_mission_drop',
    label: '"Line up a cartel Air-Drop. I want the cash."',
    tag: 'Mission',
    effects: [{ kind: 'start_mission', mission: 'smuggler_drop' }, { kind: 'bond', delta: 4 }, { kind: 'close' }],
  });

  choices.push({
    id: 'maya_back_tarmac',
    label: '"Drop back to Solara Strip—we\'re stealing another plane."',
    tag: 'Tarmac Heist',
    effects: [{ kind: 'return_tarmac' }],
  });

  return {
    id: 'inflight_root',
    speaker: 'Maya Vega',
    mood,
    text,
    choices,
  };
}

export const MAYA_QUIPS = {
  liftoffClean: "Wheels up! Crank the EDM and own this skyline!",
  liftoffHot: "We're off the dirt! Bank hard—LSPD's crawling up our tail!",
  bridgeStunt: "Under the bridge at full burn?! You've got a death wish—do it again!",
  knifeStunt: "Shaving paint off downtown towers?! Hell yeah, keep it sideways!",
  waveStunt: "Salt spray on the belly—keep pushing it, psycho!",
  towerBuzz: "Haha, tower controller just hit the floor! That's how you send a message.",
  rainStart: "Storm's rolling over the bay—good cover from the pigs.",
  wantedHigh: "Full LSPD lockdown! Rip through a cyan Jammer Gate or torch 'em!",
  missionPass: "Clean score, filthy payout. Drinks are on your tab tonight.",
  jamSuccess: "Fried their frequency—dropped a star off our back. Move!",
  moraleBoost: "Alright, alright, smooth move. Overclocked your afterburner—punch it!",
};
