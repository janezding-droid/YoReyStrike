/** 暗黑奇幻色票：背景低飽和；敵方警示鮮紅／暗橘；我方聖金、冰藍、毒綠、猩紅、幽紫。 */
export const PAL = {
  ink: '#0b0a0d', outline: '#120e10',
  ground: {
    stone: ['#2a2a2e', '#2e2d31', '#26262b', '#313033'], stoneLine: '#19191d',
    waste: ['#2b2822', '#302c25', '#27241f'], scorch: ['#211d1d', '#282120', '#1b1819'],
    moss: '#2f3a2c', bone: '#57534a', crack: '#141316',
  },
  wallTop: '#5a5a63', wallSide: '#33333b', wallEdge: '#7a7a85',
  crate: '#8a5a2f', crateEdge: '#c98a4a', jar: '#a0643c',
  danger: '#ff2a2a', dangerFill: '#ff3b1f', dangerEdge: '#ffb199', dangerDark: '#3a0000',
  gold: '#f3c65b', goldDeep: '#a8761c', ice: '#8fd8ff', venom: '#7bdc5a', blood: '#e2324a',
  soul: '#a98bff', holy: '#fff0b8', steel: '#c9d0da', iron: '#7d8592', fire: '#ff8a2c',
  acid: '#c6e03c', ghost: '#6fb7ff', ember: '#c8491c',
  hp: '#c8323c', xp: '#4aa3c9', skin: '#d8ad8a',
  gem: ['#4fd07a', '#4aa3ff', '#b06bff', '#ffcb45', '#ff4b5c'],
  text: { normal: '#f4efe6', crit: '#ffd23f', super: '#ff8a1f', ultra: '#ff2e4a', heal: '#6fe08a', shred: '#c58bff' },
} as const;

/** 首領輪迴階級的王冠光環色 */
export const CYCLE_COLORS = ['#f3c65b', '#ff5a5a', '#b06bff', '#4fd8ff', '#8dff6a', '#ffffff'];
