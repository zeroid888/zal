// seed.js — каталог упражнений, мышечные ориентиры и стартовая программа.
// Стартовая программа: man-body-lite2 в редакции «оригинал + мелкие правки».
// Всё это только начальные данные: пользователь правит их в приложении,
// после первого запуска источник истины — IndexedDB.

export const SCHEMA_VERSION = 1;

// Мышечные группы и ориентиры недельного объёма (рабочих подходов в неделю).
// mev — минимум для роста, mav — верх продуктивного диапазона, mrv — потолок.
// Значения по RP / доказательной базе (приближённо, под подсветку зон).
export const MUSCLES = [
  { key: 'chest',       label: 'Грудь',           mev: 10, mav: 20, mrv: 22 },
  { key: 'back',        label: 'Спина',           mev: 10, mav: 22, mrv: 25 },
  { key: 'quads',       label: 'Квадрицепс',      mev: 8,  mav: 18, mrv: 20 },
  { key: 'hamstrings',  label: 'Бицепс бедра',    mev: 6,  mav: 16, mrv: 20 },
  { key: 'glutes',      label: 'Ягодицы',         mev: 0,  mav: 12, mrv: 16 },
  { key: 'delts_front', label: 'Передняя дельта', mev: 0,  mav: 12, mrv: 16 },
  { key: 'delts_side',  label: 'Средняя дельта',  mev: 8,  mav: 22, mrv: 26 },
  { key: 'delts_rear',  label: 'Задняя дельта',   mev: 4,  mav: 18, mrv: 22 },
  { key: 'biceps',      label: 'Бицепс',          mev: 8,  mav: 20, mrv: 26 },
  { key: 'triceps',     label: 'Трицепс',         mev: 6,  mav: 14, mrv: 18 },
  { key: 'calves',      label: 'Икры',            mev: 8,  mav: 16, mrv: 20 },
  { key: 'abs',         label: 'Пресс',           mev: 0,  mav: 20, mrv: 25 },
];

export const MUSCLE_LABEL = Object.fromEntries(MUSCLES.map(m => [m.key, m.label]));

// Шаг добавления веса по типу оборудования (кг), используется движком прогрессии.
export const EQUIPMENT_INCREMENT = {
  barbell: 2.5,
  smith: 2.5,
  dumbbell: 2.0,
  machine: 2.5,
  cable: 2.5,
  bodyweight: 1.0,
};

// Каталог упражнений. id стабилен и используется для истории и подсчёта объёма.
// muscle — основная группа (полный зачёт в объём), secondary — вспомогательные.
export const EXERCISE_TEMPLATES = [
  // Тренировка 1
  { id: 'squat_smith',        name: 'Присед в Смите',                 muscle: 'quads',       secondary: ['glutes','hamstrings'], equipment: 'smith',    repMin: 10, repMax: 12, restSec: 180, notes: 'Пятки не отрывать, таз не скручивать. Таз назад — больше ягодицы, колени вперёд — квадрицепс.' },
  { id: 'incline_bb_press',   name: 'Жим штанги в наклоне',           muscle: 'chest',       secondary: ['delts_front','triceps'], equipment: 'barbell', repMin: 12, repMax: 15, restSec: 180, notes: 'Опора ногами жёсткая, локоть не уводить до 90°. Наклон 15-45°: выше — больше верх груди.' },
  { id: 'leg_extension',      name: 'Разгибания голени',              muscle: 'quads',       secondary: [],                       equipment: 'machine',  repMin: 12, repMax: 15, restSec: 90,  notes: 'Можно сильнее отклонить спину для растяжения квадрицепса. Валик на сгибе стопы.' },
  { id: 'pec_deck',           name: 'Сведения в бабочке',             muscle: 'chest',       secondary: ['delts_front'],          equipment: 'machine',  repMin: 12, repMax: 15, restSec: 90,  notes: 'Не сутулиться, иначе нагрузка уходит в малую грудную.' },
  { id: 'triceps_rope',       name: 'Трицепс разгибания с канатом',   muscle: 'triceps',     secondary: [],                       equipment: 'cable',    repMin: 12, repMax: 15, restSec: 90,  notes: 'Поясницу не перепрогибать, пресс напрячь. Замена — французский жим с гантелями.' },
  { id: 'lat_raise_db',       name: 'Махи в стороны (гантели)',       muscle: 'delts_side',  secondary: [],                       equipment: 'dumbbell', repMin: 12, repMax: 15, restSec: 75,  notes: 'Упражнение обманчивое из-за рычага — не бойтесь добавлять вес при правильной технике.' },

  // Тренировка 2
  { id: 'hyperextension',     name: 'Гиперэкстензия',                 muscle: 'hamstrings',  secondary: ['glutes','back'],        equipment: 'bodyweight', repMin: 12, repMax: 15, restSec: 90, notes: 'Делать так, чтобы забивалась преимущественно задняя поверхность бедра. Вес — блин к груди.' },
  { id: 'leg_curl',           name: 'Сгибания ног',                   muscle: 'hamstrings',  secondary: ['calves'],               equipment: 'machine',  repMin: 12, repMax: 15, restSec: 90,  notes: 'Таз не отрывать, поясницу не прогибать. Валик на Ахиллово сухожилие.' },
  { id: 'lat_pulldown_wide',  name: 'Тяга верхнего блока широким хватом', muscle: 'back',   secondary: ['biceps','delts_rear'],  equipment: 'cable',    repMin: 12, repMax: 15, restSec: 150, notes: 'Отклонение назад за счёт таза, не позвоночника. Локти чуть вперёд.' },
  { id: 'seated_calf',        name: 'Икры сидя',                      muscle: 'calves',      secondary: [],                       equipment: 'machine',  repMin: 12, repMax: 15, restSec: 90,  notes: 'Камбаловидная. Не ставить ноги на край пальцев.' },
  { id: 'seated_row',         name: 'Горизонтальная тяга',            muscle: 'back',        secondary: ['delts_rear','biceps'],  equipment: 'cable',    repMin: 12, repMax: 15, restSec: 150, notes: 'Наклон вперёд с прямой спиной — больше широчайшая.' },
  { id: 'bb_curl',            name: 'Бицепс со штангой',              muscle: 'biceps',      secondary: [],                       equipment: 'barbell',  repMin: 12, repMax: 15, restSec: 90,  notes: 'Жёсткое положение, ноги и пресс напряжены.' },
  { id: 'crunch',             name: 'Скручивания на пресс',           muscle: 'abs',         secondary: [],                       equipment: 'bodyweight', repMin: 15, repMax: 20, restSec: 60, notes: 'Не подниматься высоко. Отягощение — блин за голову.' },

  // Тренировка 3 (отредактирована)
  { id: 'leg_press',          name: 'Жим ногами (низкая широкая постановка)', muscle: 'quads', secondary: ['glutes'],            equipment: 'machine',  repMin: 12, repMax: 15, restSec: 180, notes: 'Максимум на квадрицепс. Только без травм колен. К амплитуде привыкать постепенно.' },
  { id: 'bench_press',        name: 'Жим штанги лёжа',                muscle: 'chest',       secondary: ['delts_front','triceps'], equipment: 'barbell', repMin: 12, repMax: 15, restSec: 180, notes: 'Опора ногами жёсткая, локоть не уводить до 90°.' },
  { id: 'standing_calf',      name: 'Икры стоя',                      muscle: 'calves',      secondary: [],                       equipment: 'machine',  repMin: 12, repMax: 15, restSec: 90,  notes: 'Гастрокнемиус. Разогреть голеностоп. Упор в основание пальцев.' },
  { id: 'lat_raise_cable',    name: 'Махи в кабеле',                  muscle: 'delts_side',  secondary: [],                       equipment: 'cable',    repMin: 12, repMax: 15, restSec: 75,  notes: 'Замена протяжки штанги: чище и безопаснее для плеча. Движение от локтя.' },
  { id: 'face_pull',          name: 'Face pull (обратная бабочка)',   muscle: 'delts_rear',  secondary: ['back'],                 equipment: 'cable',    repMin: 15, repMax: 20, restSec: 75,  notes: 'Добавлено: прямая работа на заднюю дельту. Тянуть к лицу, локти высоко.' },
  { id: 'triceps_handle',     name: 'Трицепс с рукоятью',             muscle: 'triceps',     secondary: [],                       equipment: 'cable',    repMin: 12, repMax: 15, restSec: 90,  notes: 'Не висеть и не опираться на канаты.' },

  // Тренировка 4 (отредактирована)
  { id: 'rdl',                name: 'Румынская тяга (RDL)',           muscle: 'hamstrings',  secondary: ['glutes','back'],        equipment: 'barbell',  repMin: 10, repMax: 12, restSec: 180, notes: 'Добавлено: hip-hinge под нагрузкой. Спина прямая, таз назад, штанга вдоль ног, колени мягкие.' },
  { id: 'glute_bridge',       name: 'Ягодичный мост со штангой',      muscle: 'glutes',      secondary: ['hamstrings'],           equipment: 'barbell',  repMin: 12, repMax: 15, restSec: 150, notes: 'Пресс напрячь, позвоночник прямой, без перепрогиба.' },
  { id: 'lat_pulldown_narrow',name: 'Тяга верхнего блока узким параллельным', muscle: 'back', secondary: ['biceps','delts_rear'], equipment: 'cable',  repMin: 10, repMax: 12, restSec: 150, notes: 'Отклонение за счёт таза, спину не перепрогибать.' },
  { id: 'shoulder_press',     name: 'Жим на плечи',                   muscle: 'delts_front', secondary: ['triceps','delts_side'], equipment: 'machine',  repMin: 12, repMax: 15, restSec: 150, notes: 'Руки до конца не выпрямлять. Замена — жим сидя.' },
  { id: 'seated_row_wide',    name: 'Тяга горизонтальная широким (локоть 45°)', muscle: 'back', secondary: ['delts_rear','biceps'], equipment: 'cable', repMin: 12, repMax: 15, restSec: 150, notes: 'Локти ровно 45° — акцент на внутреннюю часть спины.' },
  { id: 'leg_raise',          name: 'Подъём ног (пресс)',             muscle: 'abs',         secondary: [],                       equipment: 'bodyweight', repMin: 12, repMax: 15, restSec: 60, notes: 'Поясницу не прогибать, ноги не выводить за уровень таза.' },
  { id: 'scott_curl',         name: 'Бицепс Скотта (в тренажёре)',    muscle: 'biceps',      secondary: [],                       equipment: 'machine',  repMin: 12, repMax: 15, restSec: 90,  notes: 'Только в тренажёре (риск отрыва со штангой). Замена со штангой — обычный подъём.' },
];

export const TEMPLATE_BY_ID = Object.fromEntries(EXERCISE_TEMPLATES.map(t => [t.id, t]));

// Стартовая программа (отредактированная). Объём по фазам — общий для всех упражнений.
export const PROGRAM = {
  id: 'man-body-lite2-edit',
  title: 'Зал — 2/2 (масса)',
  source: 'man-body-lite2 (Илья Петров), редакция «оригинал + правки»',
  goal: 'hypertrophy',
  durationWeeks: 8,
  // рабочих подходов на упражнение по фазам
  phases: [
    { id: 'p1', weeks: '1-2', sets: 3 },
    { id: 'p2', weeks: '3-5', sets: 4 },
    { id: 'p3', weeks: '6-8', sets: 5 },
  ],
  scheduleText: 'Тр1 / Тр2 / отдых / отдых / Тр3 / Тр4 / отдых / отдых',
  defaultTargetRir: 2,
  // tempo/принципы — для справки на экране упражнения
  principles: {
    tempo: '2-3 сек вниз (растяжение), 1 сек вверх (сокращение), выдох на усилии',
    failure: 'Останавливаться за 1-2 повтора до отказа (RIR 1-2)',
    rest: 'Между рабочими подходами 2-5 мин; внутри суперсета ~1 мин',
  },
  routines: [
    {
      id: 'w1', title: 'Тренировка 1', focus: 'Ноги (квадрицепс) + грудь/плечи/трицепс',
      items: [
        { templateId: 'squat_smith' },
        { templateId: 'incline_bb_press' },
        { templateId: 'leg_extension' },
        { templateId: 'pec_deck' },
        { templateId: 'triceps_rope' },
        { templateId: 'lat_raise_db' },
      ],
    },
    {
      id: 'w2', title: 'Тренировка 2', focus: 'Задняя цепь + спина + бицепс/пресс',
      items: [
        { templateId: 'hyperextension' },
        { templateId: 'leg_curl' },
        { templateId: 'lat_pulldown_wide' },
        { templateId: 'seated_calf' },
        { templateId: 'seated_row' },
        { templateId: 'bb_curl', superset: 's2' },
        { templateId: 'crunch', superset: 's2' },
      ],
    },
    {
      id: 'w3', title: 'Тренировка 3', focus: 'Ноги (жим) + грудь/плечи/трицепс',
      items: [
        { templateId: 'leg_press' },
        { templateId: 'bench_press' },
        { templateId: 'standing_calf' },
        { templateId: 'lat_raise_cable' },
        { templateId: 'face_pull' },
        { templateId: 'triceps_handle' },
      ],
    },
    {
      id: 'w4', title: 'Тренировка 4', focus: 'Задняя цепь/ягодицы + спина/плечи + пресс/бицепс',
      items: [
        { templateId: 'rdl' },
        { templateId: 'glute_bridge' },
        { templateId: 'lat_pulldown_narrow' },
        { templateId: 'shoulder_press' },
        { templateId: 'seated_row_wide' },
        { templateId: 'leg_raise', superset: 's4' },
        { templateId: 'scott_curl', superset: 's4' },
      ],
    },
  ],
};
