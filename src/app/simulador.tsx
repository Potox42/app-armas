import { useEffect, useRef, useState } from 'react';
import { SoloPro, useLicenciaApp } from '@/components/Activacion';
import { Platform, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { router } from 'expo-router';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import * as Speech from 'expo-speech';
import { CamaraDiana } from '@/components/CamaraDiana';
import { Chips } from '@/components/Chips';
import { Diana } from '@/components/Diana';
import { Campo } from '@/components/Formulario';
import { Button, Card, Screen, Segmented, s } from '@/components/ui';
import { useStore } from '@/data/store';
import type { Disparo } from '@/data/types';
import { calibreEnMm, DIANAS, puntuar, type ModeloDiana } from '@/lib/diana';
import { pitar, prepararPitidos } from '@/lib/pitidos';
import { pasoEn, plan, PROGRAMAS, type Idioma, type Paso, type Programa } from '@/lib/simulador';
import { colors, radius, space } from '@/theme';

/**
 * Simulador de tirada: el móvil hace de juez y de luces. Dice las órdenes en voz alta y la
 * pantalla se pone en rojo o en verde con la cuenta atrás, para entrenar los tiempos sin campo.
 */
export default function Simulador() {
  const { esPro } = useLicenciaApp();
  if (!esPro) {
    return (
      <Screen title="Simulador de tirada" kicker="Entrenar" back="/entrenar">
        <SoloPro que="El simulador de tirada" />
      </Screen>
    );
  }
  return <SimuladorPro />;
}

function SimuladorPro() {
  const [programa, setPrograma] = useState<Programa>(PROGRAMAS[0]);
  const [series, setSeries] = useState(String(PROGRAMAS[0].series));
  const [idioma, setIdioma] = useState<Idioma>('es');
  const [sonido, setSonido] = useState<Sonido>('ambos');
  const [pasos, setPasos] = useState<Paso[] | null>(null);
  // Modo: solo tiempos (como siempre) o con el visor de la diana reconociendo los impactos, como en el entreno.
  const [modo, setModo] = useState<Modo>('tiempos');
  const { armas, sesiones } = useStore().datos;
  const ultima = [...sesiones].sort((a, b) => b.fecha.localeCompare(a.fecha))[0]?.armaId;
  const [armaId, setArmaId] = useState<string | undefined>(armas.find((a) => a.id === ultima)?.id ?? armas[0]?.id);
  const arma = armas.find((a) => a.id === armaId);
  // Tiro rápido se tira sobre la diana de tiro rápido; el resto, sobre la de precisión.
  const modelo = programa.id === 'rapido' ? DIANAS.rapido : DIANAS.precision;
  const calibre = calibreEnMm(arma?.calibre, modelo.calibre);

  if (pasos) {
    return (
      <EnMarcha
        pasos={pasos}
        idioma={idioma}
        sonido={sonido}
        disparos={5 * Number(series)}
        diana={modo === 'diana' ? { modelo, calibre, armaId, programa, series: Number(series) } : undefined}
        onFin={() => setPasos(null)}
      />
    );
  }

  return (
    <Screen title="Simulador de tirada" kicker="Entrenar" back="/entrenar">
      <Text style={s.muted}>
        El móvil da las órdenes en voz alta y hace de luces: rojo para esperar y verde para disparar. Sirve para entrenar los
        tiempos en casa (en seco) o en el campo.
      </Text>
      <Pressable onPress={() => router.push('/amigos')} hitSlop={8}>
        <Text style={{ color: colors.accent, fontWeight: '700' }}>¿Tiras con amigos? Abre la tirada con amigos ›</Text>
      </Pressable>
      {PROGRAMAS.map((p) => (
        <Card
          key={p.id}
          onPress={() => {
            setPrograma(p);
            setSeries(String(p.series));
          }}
          style={[st.programa, p.id === programa.id && st.elegido]}
        >
          <Text style={s.text}>{p.nombre}</Text>
          <Text style={[s.muted, { fontSize: 13 }]}>{p.detalle}</Text>
        </Card>
      ))}
      <Text style={st.etiqueta}>Modo</Text>
      <Segmented
        value={modo}
        onChange={setModo}
        options={[{ value: 'tiempos', label: 'Solo tiempos' }, { value: 'diana', label: 'Con visor de diana' }]}
      />
      {modo === 'diana' && (
        <>
          <Text style={[s.muted, { fontSize: 13 }]}>
            Pon el móvil en el catalejo, como en el entreno con cámara: la app reconoce cada impacto, lo puntúa y lo apunta en su
            serie. Al terminar ves la diana con los puntos y puedes guardarla como entrenamiento. Diana: {modelo.nombre}.
          </Text>
          {Platform.OS !== 'web' && (
            <Text style={[s.muted, { fontSize: 13, color: colors.accent }]}>De momento el visor solo funciona en la versión web.</Text>
          )}
          {armas.length > 0 && (
            <>
              <Text style={st.etiqueta}>Arma</Text>
              <Chips opciones={armas.map((a) => ({ value: a.id, label: `${a.marca} ${a.modelo}`.trim() }))} valor={armaId} onChange={setArmaId} />
            </>
          )}
        </>
      )}
      <Text style={st.etiqueta}>Series</Text>
      <Segmented value={series} onChange={setSeries} options={['1', '2', '4', '6'].map((n) => ({ value: n, label: n }))} />
      <Text style={st.etiqueta}>Órdenes</Text>
      <Segmented value={idioma} onChange={setIdioma} options={[{ value: 'es', label: 'En español' }, { value: 'en', label: 'En inglés' }]} />
      {Platform.OS === 'web' && (
        <>
          <Text style={st.etiqueta}>Sonido</Text>
          <Segmented
            value={sonido}
            onChange={setSonido}
            options={[{ value: 'ambos', label: 'Voz y pitidos' }, { value: 'voz', label: 'Solo voz' }, { value: 'pitidos', label: 'Solo pitidos' }]}
          />
          <Text style={[s.muted, { fontSize: 12 }]}>
            Un pitido al empezar el minuto de preparación. Justo antes de abrirse el fuego, la voz cuenta 4, 3, 2, 1 (solo con
            pitidos, un pip por segundo). Doble pitido: fuego. Pitido largo: alto, fin del tiempo. Tres pips rápidos: quedan 30 s de la serie (solo en 150 s y precisión).
            En tiro rápido, doble pitido y pitido largo en cada una de las 5 apariciones.
          </Text>
        </>
      )}
      <Button
        title="Empezar"
        onPress={() => {
          // En el iPhone la voz y el audio tienen que arrancar con un toque: se preparan aquí.
          prepararPitidos();
          // Un solo pitido al empezar la preparación de la primera serie (en las siguientes, el pitido largo de fin).
          if (sonido !== 'voz') pitar('cuenta');
          if (sonido !== 'pitidos') Speech.speak(idioma === 'es' ? 'Empezamos.' : 'Starting.', { language: idioma === 'es' ? 'es-ES' : 'en-GB' });
          setPasos(plan(programa, Number(series)));
        }}
      />
      <Text style={[s.muted, { fontSize: 12 }]}>
        Quita el modo silencio del iPhone para oír las órdenes. Los tiempos siguen el reglamento de pistola ISSF (1 minuto para
        cargar, 7 segundos de luz roja en tiro rápido, 1 minuto entre series). El reglamento da las órdenes en inglés; en
        español son una traducción. Entre series hay una sola cuenta de 1 minuto para descargar y volver a cargar. Respeta siempre las normas de seguridad de tu campo.
      </Text>
    </Screen>
  );
}

type Sonido = 'ambos' | 'voz' | 'pitidos';
type Modo = 'tiempos' | 'diana';
interface ConDiana {
  modelo: ModeloDiana;
  calibre: number;
  armaId?: string;
  programa: Programa;
  series: number;
}
// Impacto apuntado durante la tirada: su serie y la hoja (al cambiar de hoja el visor empieza de cero).
type Impacto = Disparo & { serie: number; hoja: number };
// Un color por serie, para distinguir en la diana los impactos de cada una.
const COLORES_SERIE = ['#2F8CFF', '#FF3B30', '#2ECC71', '#FFB020', '#C04DFF', '#00D2D3'];
const colorSerie = (serie: number) => COLORES_SERIE[(serie - 1) % COLORES_SERIE.length];
const conColor = (ds: Impacto[]) => ds.map((d) => ({ ...d, color: colorSerie(d.serie) }));

function EnMarcha({ pasos, idioma, sonido, disparos, diana, onFin }: {
  pasos: Paso[];
  idioma: Idioma;
  sonido: Sonido;
  disparos: number;
  diana?: ConDiana;
  onFin: () => void;
}) {
  // Pantalla siempre encendida mientras dura la tirada (en la web, solo si Safari lo permite).
  useEffect(() => {
    let activa = false;
    activateKeepAwakeAsync('simulador').then(() => { activa = true; }).catch(() => {});
    return () => {
      if (activa) deactivateKeepAwake('simulador').catch(() => {});
    };
  }, []);
  const [comienzo, setComienzo] = useState(() => Date.now());
  const [ahora, setAhora] = useState(() => Date.now());
  const [parado, setParado] = useState(false); // «Parar»: también se pregunta por los disparos
  const dicho = useRef(-1);
  const [impactos, setImpactos] = useState<Impacto[]>([]);
  const [hoja, setHoja] = useState(0);
  const { width: anchoPantalla } = useWindowDimensions();
  const pitado = useRef('');
  const ordenPendiente = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const puntosPendientes = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const impactosRef = useRef(impactos);
  useEffect(() => {
    impactosRef.current = impactos;
  });
  const conDiana = !!diana;

  useEffect(() => {
    const t = setInterval(() => setAhora(Date.now()), 100);
    return () => {
      clearInterval(t);
      clearTimeout(ordenPendiente.current);
      clearTimeout(puntosPendientes.current);
      Speech.stop().catch(() => {});
    };
  }, []);

  const t = ahora - comienzo;
  const i = pasoEn(pasos, t);

  const voz = sonido !== 'pitidos';
  const pitidos = sonido !== 'voz';

  useEffect(() => {
    // El último paso dura 1 ms y casi nunca coincide con el reloj: al terminar se anuncia igual.
    if (parado) {
      clearTimeout(ordenPendiente.current);
      clearTimeout(puntosPendientes.current);
      return;
    }
    const k = i ?? pasos.length - 1;
    if (k === dicho.current) return;
    dicho.current = k;
    const orden = pasos[k].orden;
    // Doble pitido al abrirse el tiempo de disparo y pitido largo al cerrarse, en todas las modalidades.
    const pitido = !pitidos ? null : pasos[k].luz === 'verde' ? 'fuego' : pasos[k - 1]?.luz === 'verde' ? 'alto' : null;
    if (pitido) pitar(pitido);
    // Con visor, al acabar cada serie la voz dice sus puntos (y el total al final), después de las
    // órdenes y dando unos segundos a la cámara para apuntar el último disparo.
    if (voz && conDiana && pasos[k].luz === 'nada' && pasos[k - 1]?.luz === 'verde') {
      const n = pasos[k - 1].serie, ultima = k === pasos.length - 1;
      clearTimeout(puntosPendientes.current);
      puntosPendientes.current = setTimeout(() => {
        const todos = impactosRef.current, ds = todos.filter((d) => d.serie === n);
        if (!ds.length) return;
        const suma = ds.reduce((tot, d) => tot + d.valor, 0), total = todos.reduce((tot, d) => tot + d.valor, 0);
        const texto = idioma === 'es'
          ? `Serie ${n}: ${suma} puntos.${ultima ? ` Total: ${total} puntos.` : ''}`
          : `Series ${n}: ${suma} points.${ultima ? ` Total: ${total} points.` : ''}`;
        Speech.speak(texto, { language: idioma === 'es' ? 'es-ES' : 'en-GB' });
      }, 4500);
    }
    if (!voz || !orden) return;
    const decirOrden = () => Speech.speak(orden[idioma], { language: idioma === 'es' ? 'es-ES' : 'en-GB' });
    // Con voz y pitidos a la vez, la voz no pisa el pitido (en el iPhone, mientras habla puede no
    // oírse): la salida la da el doble pitido y, tras el pitido largo, se espera a que acabe para hablar.
    if (pitido === 'fuego') return;
    if (pitido === 'alto') {
      clearTimeout(ordenPendiente.current);
      ordenPendiente.current = setTimeout(decirOrden, 950);
    } else decirOrden();
  }, [i, pasos, idioma, voz, pitidos, parado, conDiana]);

  // Avisos de tiempo: cuenta atrás de 4 s antes de abrirse el fuego (el número con voz, o un pip)
  // y aviso a falta de 30 s en las series largas.
  const restante = i === null ? 0 : Math.ceil((pasos[i].fin - t) / 1000);
  useEffect(() => {
    if (i === null || parado) return;
    const p = pasos[i];
    const clave = `${i}:${restante}`;
    if (clave === pitado.current) return;
    pitado.current = clave;
    // Justo antes de abrirse el tiempo de disparo de cada serie (fin de la preparación en precisión,
    // fin de la luz roja de «Atención» en las demás): 4, 3, 2, 1 y, al abrirse, el doble pitido.
    const antesDeFuego = pasos[i + 1]?.luz === 'verde' && (p.luz === 'nada' || !!p.orden);
    if (antesDeFuego && restante >= 1 && restante <= 4) {
      // Con voz, la cuenta la dice la voz; solo con pitidos, un pip por segundo.
      if (voz) Speech.speak(String(restante), { language: idioma === 'es' ? 'es-ES' : 'en-GB', rate: 1.2 });
      else pitar('cuenta');
    } else if (pitidos && p.luz === 'verde' && p.fin - p.inicio >= 60_000 && restante === 30) pitar('aviso');
  }, [i, restante, pasos, pitidos, voz, idioma, parado]);

  if (i === null || parado) {
    return (
      <Screen title={parado ? 'Tirada parada' : 'Tirada terminada'} kicker="Simulador" back="/entrenar">
        {diana && impactos.length > 0 ? (
          <ResultadoDiana diana={diana} impactos={impactos} />
        ) : (
          <>
            <Text style={s.muted}>Buen trabajo. Apunta tus puntos en un entrenamiento si quieres guardarlos.</Text>
            <ApuntarDisparos previstos={disparos} />
          </>
        )}
        <Button title="Otra tirada" onPress={onFin} />
      </Screen>
    );
  }

  const paso = pasos[i];
  const quedan = restante;
  const siguiente = pasos[i + 1];
  const fondo = paso.luz === 'verde' ? '#0E8A4A' : paso.luz === 'roja' ? '#B3202E' : colors.bg;

  const botones = (
    <View style={[st.botones, diana && { marginTop: 0 }]}>
      {paso.saltable && (
        <Pressable style={[st.boton, st.listo]} onPress={() => setComienzo((c) => c - (paso.fin - t))}>
          <Text style={st.botonTexto}>Listo</Text>
        </Pressable>
      )}
      <Pressable
        style={st.boton}
        onPress={() => {
          Speech.stop().catch(() => {});
          setParado(true);
        }}
      >
        <Text style={st.botonTexto}>Parar</Text>
      </Pressable>
    </View>
  );

  if (diana) {
    // Arriba las luces y la cuenta atrás (más pequeñas) y debajo el visor de la diana.
    const deLaSerie = impactos.filter((d) => d.serie === paso.serie);
    const enHoja = impactos.filter((d) => d.hoja === hoja);
    const suma = deLaSerie.reduce((tot, d) => tot + d.valor, 0);
    const total = impactos.reduce((tot, d) => tot + d.valor, 0);
    const ultimo = deLaSerie[deLaSerie.length - 1];
    const marcador = `Serie ${paso.serie}/${diana.series} · ${deLaSerie.length}/5${ultimo ? ` · Último ${ultimo.valor}` : ''} · Serie ${suma} · Total ${total}`;
    // Franja de luces y cuenta atrás, baja para que quepa con la diana: se queda fija arriba al
    // desplazar la pantalla y sale también encima de la cámara a pantalla completa.
    const franja = (
      <View style={[st.franja, { backgroundColor: fondo }]}>
        <View style={{ flex: 1 }}>
          <Text style={st.franjaRotulo} numberOfLines={2}>{paso.rotulo}</Text>
          {!!siguiente && <Text style={st.franjaSiguiente} numberOfLines={1}>Después: {siguiente.rotulo}</Text>}
        </View>
        <Text style={st.franjaCuenta}>{quedan}</Text>
        {paso.saltable && (
          <Pressable style={[st.franjaBoton, st.listo]} hitSlop={6} onPress={() => setComienzo((c) => c - (paso.fin - t))}>
            <Text style={st.franjaBotonTexto}>Listo</Text>
          </Pressable>
        )}
        <Pressable
          style={st.franjaBoton}
          hitSlop={6}
          onPress={() => {
            Speech.stop().catch(() => {});
            setParado(true);
          }}
        >
          <Text style={st.franjaBotonTexto}>Parar</Text>
        </Pressable>
      </View>
    );
    return (
      <ScrollView style={{ flex: 1, backgroundColor: colors.bg }} contentContainerStyle={{ paddingBottom: space.xl }} stickyHeaderIndices={[0]}>
        {franja}
        <View style={{ padding: space.md, gap: space.sm }}>
          <CamaraDiana
            key={`sim-${hoja}`}
            cabecera={franja}
            activo={deLaSerie.length < 5}
            modelo={diana.modelo}
            calibre={diana.calibre}
            alto={Math.round(Math.min(anchoPantalla, 480) * 0.75)}
            disparos={conColor(enHoja)}
            marcador={marcador}
            serie={paso.serie}
            onBorrar={(n) => {
              const quitar = enHoja[n];
              setImpactos((xs) => xs.filter((d) => d !== quitar));
            }}
            onImpacto={(x, y) =>
              setImpactos((xs) => [...xs, { x, y, valor: puntuar(x, y, diana.calibre, diana.modelo), serie: paso.serie, hoja }])
            }
          />
          <View style={st.filaSerie}>
            <View style={[st.punto, { backgroundColor: colorSerie(paso.serie) }]} />
            <Text style={[s.text, { textAlign: 'center', flexShrink: 1 }]}>{marcador}</Text>
          </View>
          <Pressable onPress={() => setHoja((h) => h + 1)} hitSlop={8}>
            <Text style={{ color: colors.accent, fontWeight: '700', textAlign: 'center' }}>He puesto una hoja nueva</Text>
          </Pressable>
        </View>
      </ScrollView>
    );
  }

  return (
    <View style={[st.marcha, { backgroundColor: fondo }]}>
      <Text style={st.rotulo}>{paso.rotulo}</Text>
      <Text style={st.cuenta}>{quedan}</Text>
      <Text style={st.siguiente}>{siguiente ? `Después: ${siguiente.rotulo}` : ''}</Text>
      {botones}
    </View>
  );
}

/**
 * Resultado de la tirada con visor: la diana con todos los impactos, los puntos de cada serie y la
 * opción de guardarla como entrenamiento (cuenta para la limpieza del arma y pregunta por la munición).
 */
function ResultadoDiana({ diana, impactos }: { diana: ConDiana; impactos: Impacto[] }) {
  const store = useStore();
  const { width } = useWindowDimensions();
  const lado = Math.min(width - 2 * space.lg, 400);
  const [armaId, setArmaId] = useState(diana.armaId ?? store.datos.armas[0]?.id);
  const total = impactos.reduce((t, d) => t + d.valor, 0);
  const porSerie = Array.from({ length: diana.series }, (_, k) => impactos.filter((d) => d.serie === k + 1));
  const modalidad = diana.programa.id === 'rapido' ? 'Tiro rápido' : diana.programa.id === 'precision' ? 'Precisión' : 'Standard';
  return (
    <>
      <Card style={{ alignItems: 'center', gap: space.sm }}>
        <Text style={st.totalTexto}>{total} puntos</Text>
        <Text style={s.muted}>{impactos.length} disparos · {diana.programa.nombre}</Text>
        <Diana tamano={lado} modelo={diana.modelo} calibre={diana.calibre} disparos={conColor(impactos)} />
      </Card>
      <Card style={{ gap: space.xs }}>
        {porSerie.map((ds, k) => ds.length > 0 && (
          <View key={k} style={[st.filaSerie, { justifyContent: 'flex-start' }]}>
            <View style={[st.punto, { backgroundColor: colorSerie(k + 1) }]} />
            <Text style={[s.text, { flexShrink: 1 }]}>
              Serie {k + 1}: {ds.reduce((t, d) => t + d.valor, 0)} puntos ({ds.map((d) => d.valor).join(' · ')})
            </Text>
          </View>
        ))}
      </Card>
      {store.datos.armas.length > 0 && (
        <Card style={{ gap: space.md, borderColor: colors.accent }}>
          <Text style={s.text}>¿Guardarla como entrenamiento? Los disparos contarán para la limpieza del arma.</Text>
          <Chips opciones={store.datos.armas.map((a) => ({ value: a.id, label: `${a.marca} ${a.modelo}`.trim() }))} valor={armaId} onChange={setArmaId} />
          <Button
            title="Guardar como entrenamiento"
            onPress={() => {
              if (!armaId) return;
              const id = store.guardarSesionTerminada({
                armaId,
                modalidad,
                distancia: 25,
                municion: '',
                disparosPorSerie: 5,
                seriesPrevistas: diana.series,
                registro: 'camara',
                diana: diana.modelo.id,
                calibreMm: diana.calibre,
                series: porSerie.map((ds) => ({ disparos: ds.map(({ x, y, valor }) => ({ x, y, valor })) })),
              });
              router.replace(`/sesion/${id}`);
            }}
          />
        </Card>
      )}
    </>
  );
}

/**
 * Al acabar la tirada: si se ha tirado con munición (no en seco), los disparos se suman al arma
 * (para el aviso de limpieza) y, si los cartuchos eran de casa, se restan de su munición. Igual que
 * al terminar un entrenamiento; nada se apunta sin que el tirador lo diga.
 */
function ApuntarDisparos({ previstos }: { previstos: number }) {
  const store = useStore();
  const { armas, sesiones } = store.datos;
  // Por defecto, el arma del último entrenamiento.
  const ultima = [...sesiones].sort((a, b) => b.fecha.localeCompare(a.fecha))[0]?.armaId;
  const [fuego, setFuego] = useState<'seco' | 'si' | undefined>(undefined);
  const [armaId, setArmaId] = useState<string | undefined>(armas.find((a) => a.id === ultima)?.id ?? armas[0]?.id);
  const [cuantos, setCuantos] = useState(String(previstos));
  const [origen, setOrigen] = useState<'club' | 'casa'>('club');
  const [hecho, setHecho] = useState<{ armaId: string; n: number; casa: boolean; fecha: string } | null>(null);
  const arma = armas.find((a) => a.id === (hecho?.armaId ?? armaId));
  const nombre = arma ? `${arma.marca} ${arma.modelo}`.trim() : '';
  const n = Math.max(0, Math.round(Number(cuantos.replace(',', '.')) || 0));
  const NOTA = 'Simulador de tirada';

  if (hecho) {
    return (
      <Card style={{ gap: space.sm }}>
        <Text style={s.text}>
          Apuntados {hecho.n} disparos a {nombre}{hecho.casa ? ' y restados de la munición de casa' : ''}.
        </Text>
        <Pressable
          hitSlop={10}
          onPress={() => {
            store.sumarDisparos(hecho.armaId, -hecho.n);
            if (hecho.casa) {
              const m = store.arma(hecho.armaId)?.municion?.find((x) => x.tipo === 'gasto' && x.nota === NOTA && x.cartuchos === hecho.n && x.fecha === hecho.fecha);
              if (m) store.borrarMunicion(hecho.armaId, m.id);
            }
            setHecho(null);
          }}
        >
          <Text style={{ color: colors.accent, fontWeight: '700' }}>Deshacer</Text>
        </Pressable>
      </Card>
    );
  }
  if (!armas.length) return null;
  return (
    <Card style={{ gap: space.md, borderColor: colors.accent }}>
      <Text style={s.text}>¿Has disparado con munición? Si es así, los disparos cuentan para la limpieza del arma.</Text>
      <Segmented
        value={fuego ?? ('' as 'seco')}
        onChange={setFuego}
        options={[{ value: 'seco', label: 'No, en seco' }, { value: 'si', label: 'Sí, con munición' }]}
      />
      {fuego === 'seco' && <Text style={s.muted}>No se apunta nada.</Text>}
      {fuego === 'si' && (
        <>
          <Text style={st.etiqueta}>Arma</Text>
          <Chips opciones={armas.map((a) => ({ value: a.id, label: `${a.marca} ${a.modelo}`.trim() }))} valor={armaId} onChange={setArmaId} />
          <Campo etiqueta="Disparos" valor={cuantos} onChange={setCuantos} teclado="number-pad" />
          <Text style={st.etiqueta}>Munición</Text>
          <Segmented value={origen} onChange={setOrigen} options={[{ value: 'club', label: 'Del club' }, { value: 'casa', label: 'De casa (restar)' }]} />
          <Button
            title={`Apuntar ${n} disparos`}
            onPress={() => {
              if (!armaId || !n) return;
              const h = new Date();
              const fecha = `${h.getFullYear()}-${String(h.getMonth() + 1).padStart(2, '0')}-${String(h.getDate()).padStart(2, '0')}`;
              store.sumarDisparos(armaId, n);
              if (origen === 'casa') store.anadirMunicion(armaId, { fecha, tipo: 'gasto', cartuchos: n, nota: NOTA });
              setHecho({ armaId, n, casa: origen === 'casa', fecha });
            }}
          />
        </>
      )}
    </Card>
  );
}

const st = StyleSheet.create({
  etiqueta: { color: colors.textMuted, fontSize: 13, fontWeight: '600' },
  programa: { gap: 2, paddingVertical: space.md },
  elegido: { borderColor: colors.accent, borderWidth: 2 },
  marcha: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space.xl, gap: space.lg },
  rotulo: { color: '#fff', fontSize: 26, fontWeight: '800', textAlign: 'center' },
  franja: {
    flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingBottom: 6,
    paddingTop: 'max(6px, env(safe-area-inset-top))' as never,
    paddingLeft: 'max(12px, env(safe-area-inset-left))' as never,
    paddingRight: 'max(12px, env(safe-area-inset-right))' as never,
    borderBottomWidth: 1, borderBottomColor: 'rgba(255,255,255,0.25)',
  },
  franjaRotulo: { color: '#fff', fontSize: 17, fontWeight: '800' },
  franjaSiguiente: { color: 'rgba(255,255,255,0.75)', fontSize: 12 },
  franjaCuenta: { color: '#fff', fontSize: 46, fontWeight: '900', fontVariant: ['tabular-nums'], lineHeight: 50, minWidth: 64, textAlign: 'center' },
  franjaBoton: { paddingHorizontal: 16, paddingVertical: 12, borderRadius: radius.lg, backgroundColor: 'rgba(0,0,0,0.35)' },
  franjaBotonTexto: { color: '#fff', fontSize: 16, fontWeight: '800' },
  filaSerie: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.sm },
  punto: { width: 14, height: 14, borderRadius: 7, borderWidth: 1.5, borderColor: '#fff' },
  totalTexto: { color: colors.text, fontSize: 34, fontWeight: '900' },
  cuenta: { color: '#fff', fontSize: 140, fontWeight: '900', fontVariant: ['tabular-nums'], lineHeight: 150 },
  siguiente: { color: 'rgba(255,255,255,0.75)', fontSize: 15, textAlign: 'center', minHeight: 20 },
  botones: { flexDirection: 'row', gap: space.md, marginTop: space.xl },
  boton: { paddingHorizontal: 28, paddingVertical: 14, borderRadius: radius.lg, backgroundColor: 'rgba(0,0,0,0.35)' },
  listo: { backgroundColor: 'rgba(255,255,255,0.22)' },
  botonTexto: { color: '#fff', fontSize: 17, fontWeight: '800' },
});
