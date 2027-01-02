// The questions of the tenant application and the move-in checklist, used by the server and by both portals
export const HOME_TYPES = [
  'Flat',
  'Detached house',
  'Semi-detached house',
  'Terraced house',
  'Detached bungalow',
  'Semi-detached bungalow',
  'Dormer bungalow',
  'Studio',
  'Room',
];

export const hasFloors = type => ['Flat', 'Studio', 'Room'].includes(type); // asked whether it is above the ground floor

export const BILLS_HELP = { yes: "Yes, I'd like help", no: 'No, I prefer to do it myself', unsure: "I'm not sure yet" };

export const MOVE_IN_TASKS = ['broadband', 'utilities', 'details', 'prepare'];
