// Shortcodes commonly used in commit messages, including the gitmoji convention.
const emoji: Record<string, string> = {
  adhesive_bandage: '🩹', airplane: '✈️', alembic: '⚗️', alien: '👽️', ambulance: '🚑️', apple: '🍎', arrow_down: '⬇️',
  arrow_up: '⬆️', art: '🎨', bangbang: '‼️', beers: '🍻', bento: '🍱', bookmark: '🔖', books: '📚', boom: '💥',
  bricks: '🧱', bug: '🐛', building_construction: '🏗️', bulb: '💡', busts_in_silhouette: '👥', camera_flash: '📸',
  card_file_box: '🗃️', chart_with_upwards_trend: '📈', checkered_flag: '🏁', children_crossing: '🚸', clown_face: '🤡',
  coffin: '⚰️', construction: '🚧', construction_worker: '👷', dizzy: '💫', egg: '🥚', fire: '🔥', gear: '⚙️',
  globe_with_meridians: '🌐', goal_net: '🥅', green_heart: '💚', hammer: '🔨', heavy_minus_sign: '➖',
  heavy_plus_sign: '➕', iphone: '📱', label: '🏷️', lipstick: '💄', lock: '🔒️', loud_sound: '🔊', mag: '🔍️',
  memo: '📝', money_with_wings: '💸', monocle_face: '🧐', mute: '🔇', necktie: '👔', ok_hand: '👌', package: '📦️',
  page_facing_up: '📄', passport_control: '🛂', pencil: '📝', pencil2: '✏️', penguin: '🐧', poop: '💩', pushpin: '📌',
  recycle: '♻️', rewind: '⏪️', robot: '🤖', rocket: '🚀', rotating_light: '🚨', safety_vest: '🦺', seedling: '🌱',
  see_no_evil: '🙈', sparkles: '✨', speech_balloon: '💬', star: '⭐', stethoscope: '🩺', tada: '🎉', technologist: '🧑‍💻',
  test_tube: '🧪', thread: '🧵', triangular_flag_on_post: '🚩', truck: '🚚', twisted_rightwards_arrows: '🔀',
  wastebasket: '🗑️', whale: '🐳', wheelchair: '♿️', white_check_mark: '✅', wrench: '🔧', zap: '⚡️',
  closed_lock_with_key: '🔐', heart: '❤️', warning: '⚠️', '+1': '👍', '-1': '👎', eyes: '👀', x: '❌',
};

export function replaceEmoji(text: string): string {
  return text.replace(/:([a-z0-9_+-]+):/g, (match, name: string) => (Object.hasOwn(emoji, name) ? emoji[name] : match));
}
