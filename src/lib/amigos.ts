import { puntuar, type ModeloDiana } from '@/lib/diana';

// Tirada con amigos: varios tiradores en la misma línea, con series y disparos por serie a
// elegir, tirando de forma consecutiva (cada uno su serie entera) o alterna (un disparo cada uno).

export type Orden = 'consecutivo' | 'alterno';

export interface Tiro {
  valor: number; // 0 a 10
  x?: boolean; // X (diez interior): vale 10 y sirve para desempatar
  pos?: { x: number; y: number }; // mm desde el centro
  hoja?: number; // hoja de papel en la que entró
}

export interface Turno {
  jugador: number; // posición en la lista de participantes
  serie: number; // desde 1
  disparo: number; // desde 1, dentro de la serie
}

export interface ConfigAmigos {
  nombres: string[];
  series: number;
  disparosPorSerie: number;
  orden: Orden;
}

/** Impacto reconocido en la diana: su valor y si es X (dentro del diez interior). */
export function tiroEnDiana(x: number, y: number, calibre: number, modelo: ModeloDiana): Tiro {
  const valor = puntuar(x, y, calibre, modelo);
  const x10 = valor === 10 && modelo.diezInterior > 0 && Math.hypot(x, y) - calibre / 2 <= modelo.diezInterior / 2;
  return { valor, x: x10 || undefined, pos: { x, y } };
}

export const MIN_JUGADORES = 2;
export const MAX_JUGADORES = 6;

/** Todos los turnos de la tirada, en el orden en que se tiran. */
export function turnos(c: ConfigAmigos): Turno[] {
  const t: Turno[] = [];
  const n = c.nombres.length;
  for (let serie = 1; serie <= c.series; serie++) {
    if (c.orden === 'consecutivo') {
      for (let jugador = 0; jugador < n; jugador++)
        for (let disparo = 1; disparo <= c.disparosPorSerie; disparo++) t.push({ jugador, serie, disparo });
    } else {
      for (let disparo = 1; disparo <= c.disparosPorSerie; disparo++)
        for (let jugador = 0; jugador < n; jugador++) t.push({ jugador, serie, disparo });
    }
  }
  return t;
}

/** Baraja el orden de salida (Fisher-Yates). */
export function barajar<T>(xs: T[]): T[] {
  const r = [...xs];
  for (let i = r.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [r[i], r[j]] = [r[j], r[i]];
  }
  return r;
}

export interface Marcador {
  jugador: number;
  nombre: string;
  total: number;
  disparos: number;
  equis: number;
  dieces: number; // incluye las X
  media: number;
  porSerie: number[][]; // valores de cada serie
}

/**
 * Marcador de cada tirador a partir de los tiros apuntados (en el mismo orden que los turnos).
 * Clasificación: más puntos; si empatan, más X; después, más dieces.
 */
export function clasificacion(c: ConfigAmigos, ts: Turno[], tiros: Tiro[]): Marcador[] {
  const m: Marcador[] = c.nombres.map((nombre, jugador) => ({
    jugador, nombre, total: 0, disparos: 0, equis: 0, dieces: 0, media: 0,
    porSerie: Array.from({ length: c.series }, () => [] as number[]),
  }));
  tiros.forEach((tiro, i) => {
    const turno = ts[i];
    if (!turno) return;
    const j = m[turno.jugador];
    j.total += tiro.valor;
    j.disparos += 1;
    if (tiro.x) j.equis += 1;
    if (tiro.valor === 10) j.dieces += 1;
    j.porSerie[turno.serie - 1].push(tiro.valor);
  });
  for (const j of m) j.media = j.disparos ? j.total / j.disparos : 0;
  return [...m].sort((a, b) => b.total - a.total || b.equis - a.equis || b.dieces - a.dieces);
}

/** Puesto de cada fila de la clasificación: los empatados del todo comparten puesto. */
export function puestos(m: Marcador[]): number[] {
  return m.map((j, i) => {
    let k = i;
    while (k > 0 && m[k - 1].total === j.total && m[k - 1].equis === j.equis && m[k - 1].dieces === j.dieces) k--;
    return k + 1;
  });
}
