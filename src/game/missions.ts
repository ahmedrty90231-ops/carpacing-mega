import { L1, L2 } from "./world";

export interface Pose3 {
  x: number;
  y: number;
  z: number;
  h: number;
}
export interface Mission {
  id: number;
  title: string;
  brief: string;
  level: string;
  spawn: Pose3;
  target: Pose3 & { w: number; l: number };
  /** required nose direction (otherwise either direction counts) */
  strictHeading: boolean;
  cars: (Pose3 & { color: string })[];
  cones: { x: number; y: number; z: number }[];
  par: number; // seconds for three stars
}

const E = -Math.PI / 2; // facing +X
const W = Math.PI / 2; // facing -X (0 faces -Z)
const S = Math.PI; // facing +Z

const line = (x0: number, z0: number, x1: number, z1: number, n: number, y = 0) =>
  Array.from({ length: n }, (_, i) => ({ x: x0 + ((x1 - x0) * i) / (n - 1), y, z: z0 + ((z1 - z0) * i) / (n - 1) }));

export const MISSIONS: Mission[] = [
  {
    id: 1,
    title: "Задним ходом в карман",
    level: "Новичок+",
    brief: "Заедьте задним ходом между двумя автомобилями. Нос — к проезду. Следите за зеркалами.",
    spawn: { x: -16, y: 0, z: 7, h: E },
    target: { x: 0, y: 0, z: -1.9, h: S, w: 2.6, l: 5.2 },
    strictHeading: true,
    cars: [
      { x: -2.75, y: 0, z: -1.9, h: S, color: "#e8e8e6" },
      { x: 2.75, y: 0, z: -1.9, h: 0, color: "#1c1f23" },
      { x: 3, y: 0, z: 12.5, h: E, color: "#8a9097" },
    ],
    cones: [],
    par: 45,
  },
  {
    id: 2,
    title: "Параллельная парковка",
    level: "Средний",
    brief: "Припаркуйтесь вдоль бордюра в разрыв 6,7 м. Нос — по направлению движения.",
    spawn: { x: -20, y: 0, z: 36.6, h: E },
    target: { x: 0, y: 0, z: 40, h: E, w: 2.4, l: 5.7 },
    strictHeading: true,
    cars: [
      { x: -5.6, y: 0, z: 40.1, h: E, color: "#1f3b63" },
      { x: 5.6, y: 0, z: 40.1, h: E, color: "#6d1f22" },
    ],
    cones: [],
    par: 55,
  },
  {
    id: 3,
    title: "Узкая змейка",
    level: "Сложный",
    brief: "Пройдите конусную змейку, не задев ни одного конуса, и остановитесь в финишном боксе.",
    spawn: { x: -33, y: 0, z: 26, h: E },
    target: { x: 23, y: 0, z: 26, h: E, w: 2.7, l: 5.4 },
    strictHeading: true,
    cars: [],
    cones: [
      ...line(-36, 18.5, 27, 18.5, 22),
      ...line(-36, 33.5, 27, 33.5, 22),
      ...line(-21, 20, -21, 26, 5),
      ...line(-7, 32, -7, 26, 5),
      ...line(7, 20, 7, 26, 5),
      ...line(20, 24.2, 26, 24.2, 4),
      ...line(20, 27.8, 26, 27.8, 4),
    ],
    par: 50,
  },
  {
    id: 4,
    title: "Паркинг: уровень 2",
    level: "Эксперт",
    brief: "Поднимитесь по правому пандусу на 2-й этаж и заедьте задом в место между колоннами.",
    spawn: { x: 76, y: 0, z: 25, h: 0 },
    target: { x: 52, y: L1, z: 5.5, h: E, w: 2.55, l: 5.2 },
    strictHeading: true,
    cars: [
      { x: 52, y: L1, z: 2.55, h: E, color: "#b9b2a4" },
      { x: 52, y: L1, z: 8.45, h: W, color: "#1c1f23" },
    ],
    cones: [],
    par: 90,
  },
  {
    id: 5,
    title: "Крыша: впритирку к стене",
    level: "Мастер",
    brief: "С 2-го этажа заберитесь на крышу и припаркуйтесь параллельно стене. У зеркала — считанные сантиметры.",
    spawn: { x: 60, y: L1, z: -26, h: W },
    target: { x: 78.45, y: L2, z: -19, h: 0, w: 2.4, l: 5.8 },
    strictHeading: true,
    cars: [
      { x: 78.5, y: L2, z: -13.3, h: 0, color: "#8a9097" },
      { x: 78.5, y: L2, z: -24.8, h: 0, color: "#e8e8e6" },
    ],
    cones: [],
    par: 120,
  },
];
