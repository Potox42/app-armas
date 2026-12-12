import type { AvisoProgramado } from './planAvisos';

// Avisos en la versión web (Web Push). En el iPhone solo funcionan con la app añadida a la pantalla
// de inicio (iOS 16.4 o posterior). El servidor de tirador360.es guarda la fecha, el título y un
// texto corto de cada aviso y, cuando toca, le da al móvil un «toque»; el móvil recoge entonces sus
// avisos pendientes y los muestra (lo hace sw-avisos.js, que publica scripts/web-app.js).

const API = 'https://tirador360.es/wp-json/t360/v1';
const SW = `${process.env.EXPO_BASE_URL ?? ''}/sw-avisos.js`;

const hayPush = typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const esIOS = typeof navigator !== 'undefined' && /iPhone|iPad|iPod/.test(navigator.userAgent);

export const avisosDisponibles = hayPush;

/** Por qué no se pueden activar los avisos en este móvil y qué hacer. */
export const motivoSinAvisos = esIOS
  ? 'Para recibir avisos en el iPhone, añade Tirador 360 a la pantalla de inicio (en Safari: Compartir › Añadir a pantalla de inicio), ábrela desde ese icono y activa aquí los avisos. Hace falta iOS 16.4 o posterior.'
  : 'Este navegador no admite avisos. Prueba con Chrome, Edge, Firefox o Safari actualizados.';

async function api(ruta: string, cuerpo?: unknown) {
  const r = await fetch(`${API}/${ruta}`, cuerpo === undefined ? undefined : {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(cuerpo),
  });
  if (!r.ok) throw new Error(`Servidor de avisos: ${r.status}`);
  return r.json();
}

const deB64u = (s: string) => {
  const b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
};

async function registro() {
  return (await navigator.serviceWorker.getRegistration(SW)) ?? navigator.serviceWorker.register(SW);
}

async function suscripcion(crear: boolean): Promise<PushSubscription | null> {
  if (!hayPush) return null;
  const reg = await registro();
  await navigator.serviceWorker.ready;
  const actual = await reg.pushManager.getSubscription();
  if (actual || !crear || Notification.permission !== 'granted') return actual;
  const { clave } = await api('clave');
  return reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: deB64u(clave) });
}

const datosSuscripcion = (s: PushSubscription) => {
  const j = s.toJSON();
  return { endpoint: j.endpoint, auth: j.keys?.auth };
};

/** Pide permiso (tiene que ser al tocar un botón) y se suscribe a los avisos de tirador360.es. */
export async function pedirPermisoAvisos(): Promise<boolean> {
  if (!hayPush) return false;
  const permiso = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
  if (permiso !== 'granted') return false;
  try {
    return !!(await suscripcion(true));
  } catch (e) {
    console.error('No se pudo activar los avisos', e);
    return false;
  }
}

/** Manda al servidor la lista de avisos (sustituye la anterior). */
export async function programarAvisos(plan: AvisoProgramado[]): Promise<void> {
  const s = await suscripcion(true);
  if (!s) return;
  await api('guardar', {
    suscripcion: s.toJSON(),
    avisos: plan.map((a) => ({ id: a.id, fecha: a.fecha.toISOString(), titulo: a.titulo, cuerpo: a.cuerpo })),
  });
}

/** Borra los avisos del servidor y la suscripción de este móvil. */
export async function quitarAvisos(): Promise<void> {
  const s = await suscripcion(false);
  if (!s) return;
  await api('borrar', datosSuscripcion(s)).catch(() => {});
  await s.unsubscribe();
}

export async function avisoDePrueba(): Promise<void> {
  const s = await suscripcion(true);
  if (s) await api('prueba', datosSuscripcion(s));
}
