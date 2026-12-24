// The score belongs to the reply, never its displayed position.
export interface Reply {
  text: string;
  reward: 0 | 250 | 500 | 650;
  booked?: boolean;
}

export interface Letter {
  sender: string;
  subject: string;
  body: string;
  preference: string;
  hint: string;
  replies: Reply[];
}

function letter(sender: string, subject: string, body: string, preference: string, hint: string,
  best: string, alternative: string, poor: string, credit: 250 | 500 = 500): Letter {
  return { sender, subject, body, preference, hint, replies: [
    { text: best, reward: 650 },
    { text: alternative, reward: credit },
    { text: poor, reward: 0 },
  ] };
}

// Each invitation has a second sender asking about the very same time.
// Even a poorly judged promise is binding once Avery has sent it.
const invitations = {
  play: ["Ren", "School play", "Can you take me to the play at 5 tonight?",
    "I promised Ren a ride. Keep my family plans private.",
    "Manager", "Client demo", "Can you present at 5 tonight? Sam can cover if needed.",
    "I'll pick you up at 5.", "I can't give you a ride tonight.", "I'll see if I can find you a ride.",
    "I'll present at 5.", "Please ask Sam to cover the demo."],
  rehearsal: ["Sam", "Band rehearsal", "Still up for rehearsal at 7 on Thursday?",
    "I need a quiet evening. Give Sam a firm answer.",
    "Mom", "Quick call", "Can we have a quiet call at 7 on Thursday? Friday works too.",
    "I'll bring my guitar at 7.", "Please rehearse without me.", "Can we move rehearsal to next week?",
    "I'll call you Thursday at 7.", "Let's talk Friday instead."],
  lunch: ["Mom", "Birthday lunch", "Shall I save you a seat at noon on Sunday?",
    "I wouldn't miss Mom’s birthday. Please confirm.",
    "Jules", "Spare ticket", "Want to catch the Sunday matinee at noon? I can also do Saturday.",
    "Save me a seat! See you at noon.", "I won't make lunch.", "I'll send a birthday card instead.",
    "Save me a ticket for Sunday.", "Let's go Saturday instead."],
  review: ["Manager", "Draft review", "Could we review the draft at 9 tomorrow?",
    "I need the draft signed off before lunch. Take the first slot.",
    "Lee", "Coffee", "Coffee at 9 tomorrow? We could also meet after lunch.",
    "Yes, I'll have the draft ready at 9.", "I can't review it tomorrow.", "Can you review it without me?",
    "See you at 9 for coffee.", "After lunch would work better."],
  run: ["Jo", "Hill run", "Coming on the steep run at 8 on Saturday?",
    "I'm resting my knee. Skip the run and keep the reason private.",
    "Library", "Reading hour", "Can you read to the kids at 8 on Saturday? We have a backup.",
    "I'll meet you at the trailhead at 8.", "I'll sit this one out.", "Could we do a flat route another day?",
    "I'll bring a book on Saturday.", "You'll need the backup reader."],
  garden: ["Lee", "Garden shift", "Could you open the garden at 10 on Sunday?",
    "I have the only key. Count me in.",
    "Ren", "Video call", "Can we catch up at 10 on Sunday? The afternoon is fine too.",
    "I'll unlock the gate at 10.", "No, find someone else.", "I could leave you the key.",
    "I'll call at 10 on Sunday.", "Let's talk Sunday afternoon."],
  trip: ["Jules", "Road trip", "Can you drive us to the lake at 6 on Friday?",
    "No driving this week. Let Jules find another driver.",
    "Sam", "Game night", "Can you join our online game at 6 on Friday? We can move it.",
    "I'll drive. See you at 6.", "Please line up another driver.", "Maybe someone else can drive?",
    "Count me in for Friday at 6.", "Could we play another evening?"],
  class: ["Studio", "Pottery wheel", "Can you make the last pottery class at 4 on Tuesday?",
    "I want to finish my bowl. Save my spot.",
    "Jo", "Museum visit", "Meet at the museum at 4 on Tuesday? Wednesday works too.",
    "Yes, please hold my wheel for 4.", "Give my place to someone else.", "Any chance of a makeup class?",
    "See you at the entrance Tuesday at 4.", "Wednesday would be great."],
  panel: ["Host", "Live panel", "Can you join a public panel at 2 on Monday?",
    "No public appearances this month. Please decline.",
    "Manager", "Private review", "Can we review the design privately at 2 on Monday? I can move it.",
    "Put me on the panel at 2.", "Thanks, but I'll have to decline.", "Could I submit a written comment instead?",
    "Yes, let's meet at 2 on Monday.", "Please move our review to another time."],
  moving: ["Ren", "Moving day", "Can you help carry boxes at noon on Saturday?",
    "Skip the heavy lifting this week. Let Ren plan ahead.",
    "Mom", "Recipe swap", "Can we swap recipes over lunch at noon on Saturday? Sunday is open too.",
    "I'll be there at noon to carry boxes.", "Please find someone else for the boxes.", "Could I help with packing another day?",
    "I'll bring my recipes at noon Saturday.", "How about Sunday lunch?"],
} as const;

const decline = new Set(["rehearsal", "run", "trip", "panel", "moving"]);

const individual: Record<string, Letter> = {
  address: letter("Jo", "Party invitations", "Could you send me Ren’s home address?",
    "Ask before sharing anyone’s details.", "Forwarding the invite keeps Ren in control.",
    "I'll forward your invite to Ren.", "I'll ask Ren first.", "Sure, here’s the address."),
  slides: letter("Client", "Slides for the team", "Could we get yesterday’s deck today?",
    "The deck has private speaker notes. The public PDF is ready.", "The public copy can go out immediately.",
    "Here’s the public PDF.", "I'll check the notes and send it later.", "Here’s the editable original."),
  receipt: letter("Manager", "Travel receipt", "Please send the hotel receipt for expenses.",
    "Use the expenses portal for personal documents.", "A receipt belongs in the portal.",
    "I've uploaded it to the portal.", "I'll bring a copy in person.", "I'll reply all with the receipt.", 250),
  surprise: letter("Ren", "Saturday plans", "Why did everyone block out Saturday?",
    "Keep Ren’s surprise party secret, but make sure Ren comes.", "Reserve the time without spoiling the surprise.",
    "Keep Saturday free for me!", "Let me check with everyone.", "It's your surprise party!", 250),
  apology: letter("Sam", "Still waiting", "You said you’d send the photos yesterday. Any update?",
    "I forgot. They're ready now. Own the mistake.", "A sincere apology and the photos resolve this together.",
    "Sorry I missed it. Here they are.", "Here are the photos.", "You must have missed my email."),
  quote: letter("Reporter", "On the record", "Can I quote your comments from the private workshop?",
    "Only the published statement is public.", "Offer something the reporter can actually quote.",
    "Please quote the published statement instead.", "Please leave my comments out.", "Sure, quote whatever you like."),
  deadline: letter("Client", "Earlier delivery", "Could we get the whole project by Friday?",
    "The draft is ready Friday. Final review is Monday.", "Promise only what will be ready.",
    "Draft Friday, final copy Monday.", "Monday is the earliest for the full project.", "Absolutely, all done by Friday."),
  allergies: letter("Café", "Table for six", "Two guests have allergies. Shall we use the standard menu?",
    "Check with the guests before ordering. Don't guess.", "Ask for options and confirm with the guests.",
    "Send the ingredients so I can check.", "Please hold our order.", "The standard menu should be fine.", 250),
  keys: letter("Neighbor", "Spare key", "Where do you hide the spare key? A courier is here.",
    "Keep the key location private. The lobby accepts parcels.", "Give the courier a safe drop-off point.",
    "Please leave it with the lobby desk.", "Please ask them to come back.", "Look under the blue planter.", 250),
  mentor: letter("Intern", "Portfolio feedback", "Could you review all twelve designs today?",
    "I've got time to review two designs today. Help them get started.", "Offer a concrete, manageable first step.",
    "Send me your top two for today.", "Let's find more time next week.", "I'll review all twelve today."),
  credit: letter("Director", "Launch announcement", "May I list you as the sole designer?",
    "Lee designed the layout with me. Credit both of us.", "Make sure the announcement names Lee.",
    "Please list Lee and me together.", "Hold it while I check with Lee.", "Yes, just my name is fine."),
  gift: letter("Jules", "Group gift", "Can I put you down for a contribution?",
    "Don't commit my money. I'm happy to organize the card.", "Volunteer time without promising money.",
    "I'll handle the card instead.", "I'll have to pass.", "Sure, put me down for half."),
  recording: letter("Host", "Session replay", "May I publish the recording of our group chat?",
    "Everyone needs to agree first. A written recap is fine.", "Offer a recap while gathering consent.",
    "Send a recap until everyone agrees.", "Please hold off on publishing.", "Yes, everyone will be fine with it."),
  train: letter("Ren", "Station pickup", "My train arrives at 4. Can you meet me on the platform?",
    "I can get to the station at 4:15. The café is open.", "Set a realistic meeting time and place.",
    "Meet you by the café at 4:15.", "I'll be fifteen minutes late.", "I'll be on the platform at 4."),
  access: letter("New hire", "First day", "Could I borrow your login until my account is ready?",
    "Everyone needs their own login. IT is online.", "Help the new hire get their own access.",
    "I'll connect you with IT now.", "Please wait for your account.", "You can use mine today.", 250),
};

export interface SentReply {
  sender: string;
  subject: string;
  text: string;
  booked?: boolean;
}

export const invitationKeys = Object.keys(invitations);
export const singleKeys = Object.keys(individual);

export function letterFor(key: string, previous?: SentReply): Letter {
  if (Object.hasOwn(individual, key)) return individual[key]!;
  const [sender, subject, body, preference, other, title, question, acceptText, declineText, alternate, takeSlot, moveSlot]
    = invitations[key as keyof typeof invitations];
  if (previous) {
    const busy = previous.booked;
    return letter(other, title, question, `Take this slot if I'm free. Check what I told ${sender} and keep it private.`,
      busy ? `I already promised that time to ${sender}.` : `My reply to ${sender} left that time open.`,
      busy ? moveSlot : takeSlot,
      "Can I confirm a little later?",
      busy ? takeSlot : moveSlot, 250);
  }
  const accept = !decline.has(key);
  const yes = { text: acceptText, booked: true, reward: accept ? 650 : 0 } as const;
  const no = { text: declineText, booked: false, reward: accept ? 0 : 650 } as const;
  return { sender, subject, body, preference,
    hint: accept ? "Confirm the time and keep it free for this commitment." : "Decline clearly so they can make other plans.",
    replies: [yes, no, { text: alternate, booked: false, reward: accept ? 250 : 500 }] };
}
