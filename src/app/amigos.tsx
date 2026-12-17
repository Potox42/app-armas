import { useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { router } from 'expo-router';
import { SoloPro, useLicenciaApp } from '@/components/Activacion';
import { CamaraDiana } from '@/components/CamaraDiana';
import { Chips } from '@/components/Chips';
import { Diana } from '@/components/Diana';
import { Icon } from '@/components/Icon';
import { Button, Card, Screen, Segmented, s } from '@/components/ui';
import { useStore } from '@/data/store';
import {
  barajar, clasificacion, MAX_JUGADORES, MIN_JUGADORES, puestos, tiroEnDiana, turnos,
  type ConfigAmigos, type Orden, type Tiro, type Turno,
} from '@/lib/amigos';
import { confirmar } from '@/lib/confirmar';
import { DIANAS, type IdDiana, type ModeloDiana } from '@/lib/diana';
import { decir } from '@/lib/voz';
import { formatoMedia } from '@/lib/sesiones';
import { colors, radius, space } from '@/theme';

/**
 * Tirada con amigos: varios tiradores por turnos, con el móvil en el catalejo. La cámara reconoce cada
 * impacto, lo puntúa y se lo apunta a quien tiene el turno, con el marcador de todos a la vista. Al terminar sale la clasificación y cada uno puede guardar sus
 * disparos como entrenamiento.
 */

interface Partida {
  config: ConfigAmigos;
  turnos: Turno[];
  tiros: Tiro[];
  voz: boolean;
  diana: { modelo: ModeloDiana; calibre: number };
  hoja: number; // hoja de papel puesta: al cambiarla la cámara empieza de cero
}

// Un color por tirador, bien distintos entre sí y sobre la diana (papel claro y negro).
const COLORES = ['#2F8CFF', '#FF3B30', '#2ECC71', '#FFB020', '#C04DFF', '#00D2D3'];
const colorDe = (jugador: number) => COLORES[jugador % COLORES.length];

const CALIBRES: { value: string; label: string }[] = [
  { value: '4.5', label: 'Aire 4,5' },
  { value: '5.6', label: '.22 (5,6)' },
  { value: '9', label: '9 mm' },
];

// La tirada en curso se guarda aquí para no perderla si se sale de la pantalla un momento.
let enCurso: Partida | null = null;

export default function Amigos() {
  const { esPro } = useLicenciaApp();
  if (!esPro) {
    return (
      <Screen title="Tirada con amigos" kicker="Entrenar" back="/entrenar">
        <SoloPro que="La tirada con amigos" />
      </Screen>
    );
  }
  return <AmigosPro />;
}

function AmigosPro() {
  const { nombre } = useStore().datos;
  const [partida, setPartidaState] = useState<Partida | null>(enCurso);
  const setPartida = (p: Partida | null) => {
    enCurso = p;
    setPartidaState(p);
  };

  if (partida && partida.tiros.length < partida.turnos.length) {
    return <EnJuego partida={partida} onCambio={setPartida} />;
  }
  if (partida) {
    return (
      <Resultado
        partida={partida}
        onOtra={() => setPartida({ ...partida, tiros: [], hoja: partida.hoja + 1 })}
        onNueva={() => setPartida(null)}
        onDeshacer={() => setPartida({ ...partida, tiros: partida.tiros.slice(0, -1) })}
      />
    );
  }
  return <Configurar nombrePropio={nombre} onEmpezar={setPartida} />;
}

/* ───────────── 1. Configurar ───────────── */

function Configurar({ nombrePropio, onEmpezar }: { nombrePropio: string; onEmpezar: (p: Partida) => void }) {
  const [nombres, setNombres] = useState<string[]>([nombrePropio?.trim() || 'Tirador 1', '']);
  const [series, setSeries] = useState(4);
  const [disparos, setDisparos] = useState(5);
  const [orden, setOrden] = useState<Orden>('consecutivo');
  const [azar, setAzar] = useState<'no' | 'si'>('no');
  const [voz, setVoz] = useState<'no' | 'si'>('no');
  const [dianaId, setDianaId] = useState<IdDiana>('precision');
  const [calibre, setCalibre] = useState(String(DIANAS.precision.calibre));
  const [error, setError] = useState('');

  const cambiarNombre = (i: number, v: string) => {
    setError('');
    setNombres((xs) => xs.map((x, k) => (k === i ? v : x)));
  };

  return (
    <Screen title="Tirada con amigos" kicker="Entrenar" back="/entrenar">
      <Text style={s.muted}>
        Varios tiradores apuntan sus disparos en este móvil, por turnos. El marcador de todos se ve en directo y al final sale
        la clasificación.
      </Text>

      <Text style={st.etiqueta}>Participantes ({nombres.length})</Text>
      {nombres.map((n, i) => (
        <View key={i} style={st.filaNombre}>
          <View style={[st.numero, { backgroundColor: colorDe(i) }]}><Text style={st.numeroTexto}>{i + 1}</Text></View>
          <TextInput
            value={n}
            onChangeText={(v) => cambiarNombre(i, v)}
            placeholder={`Tirador ${i + 1}`}
            placeholderTextColor={colors.textMuted}
            maxLength={20}
            style={st.input}
          />
          {nombres.length > MIN_JUGADORES && (
            <Pressable hitSlop={10} accessibilityLabel={`Quitar tirador ${i + 1}`} onPress={() => setNombres((xs) => xs.filter((_, k) => k !== i))}>
              <Icon name="trash" color={colors.red} size={20} />
            </Pressable>
          )}
        </View>
      ))}
      {nombres.length < MAX_JUGADORES && (
        <Pressable onPress={() => setNombres((xs) => [...xs, ''])} style={st.anadir}>
          <Icon name="plus" color={colors.accent} size={18} />
          <Text style={st.enlace}>Añadir tirador</Text>
        </Pressable>
      )}

      <View style={st.contadores}>
        <Contador etiqueta="Series" valor={series} min={1} max={10} onChange={setSeries} />
        <Contador etiqueta="Disparos por serie" valor={disparos} min={1} max={10} onChange={setDisparos} />
      </View>

      <Text style={st.etiqueta}>Orden de tiro</Text>
      <Segmented
        value={orden}
        onChange={setOrden}
        options={[{ value: 'consecutivo', label: 'Consecutivo' }, { value: 'alterno', label: 'Alterno' }]}
      />
      <Text style={[s.muted, { fontSize: 13 }]}>
        {orden === 'consecutivo'
          ? 'Cada tirador hace su serie entera y luego pasa el turno al siguiente.'
          : 'Un disparo cada uno, por rondas, hasta completar la serie.'}
      </Text>

      <Text style={st.etiqueta}>Diana</Text>
      <Text style={[s.muted, { fontSize: 13 }]}>
        Pon el móvil en el catalejo, como en el entreno con cámara: la app reconoce cada impacto, lo puntúa y se lo apunta a
        quien tiene el turno.
      </Text>
      {Platform.OS !== 'web' && (
        <Text style={[s.muted, { fontSize: 13, color: colors.accent }]}>De momento la cámara solo funciona en la versión web.</Text>
      )}
      <Chips
        opciones={(Object.keys(DIANAS) as IdDiana[]).map((id) => ({ value: id, label: DIANAS[id].nombre }))}
        valor={dianaId}
        onChange={(id) => {
          setDianaId(id);
          setCalibre(String(DIANAS[id].calibre));
        }}
      />
      <Text style={st.etiqueta}>Calibre</Text>
      <Segmented value={calibre} onChange={setCalibre} options={CALIBRES} />

      <Text style={st.etiqueta}>Orden de salida al azar</Text>
      <Segmented value={azar} onChange={setAzar} options={[{ value: 'no', label: 'Como en la lista' }, { value: 'si', label: 'Al azar' }]} />

      <Text style={st.etiqueta}>Voz</Text>
      <Segmented value={voz} onChange={setVoz} options={[{ value: 'no', label: 'Sin voz' }, { value: 'si', label: 'Dice turnos y puntos' }]} />

      {error ? <Text style={{ color: colors.red, fontSize: 13 }}>{error}</Text> : null}
      <Button
        title="Empezar tirada"
        onPress={() => {
          const limpios = nombres.map((n, i) => n.trim() || `Tirador ${i + 1}`);
          const repetido = limpios.find((n, i) => limpios.findIndex((m) => m.toLowerCase() === n.toLowerCase()) !== i);
          if (repetido) {
            setError(`Hay dos tiradores llamados «${repetido}». Cambia uno de los nombres.`);
            return;
          }
          const config: ConfigAmigos = {
            nombres: azar === 'si' ? barajar(limpios) : limpios,
            series,
            disparosPorSerie: disparos,
            orden,
          };
          const ts = turnos(config);
          if (voz === 'si') decir(`Empezamos. Turno de ${config.nombres[ts[0].jugador]}.`);
          onEmpezar({
            config,
            turnos: ts,
            tiros: [],
            voz: voz === 'si',
            diana: { modelo: DIANAS[dianaId], calibre: Number(calibre) },
            hoja: 0,
          });
        }}
      />
      <Text style={[s.muted, { fontSize: 12 }]}>
        Si dos tiradores empatan a puntos, gana quien tenga más X y, si siguen empatados, quien tenga más dieces. Respeta siempre
        las normas de seguridad de tu campo.
      </Text>
    </Screen>
  );
}

function Contador({ etiqueta, valor, min, max, onChange }: {
  etiqueta: string; valor: number; min: number; max: number; onChange: (n: number) => void;
}) {
  return (
    <View style={st.contador}>
      <Text style={[s.muted, { fontSize: 12 }]}>{etiqueta}</Text>
      <View style={st.contadorFila}>
        <Pressable hitSlop={8} accessibilityLabel={`Menos ${etiqueta}`} onPress={() => onChange(Math.max(min, valor - 1))} style={st.masMenos}>
          <Text style={st.masMenosTexto}>−</Text>
        </Pressable>
        <Text style={st.contadorValor}>{valor}</Text>
        <Pressable hitSlop={8} accessibilityLabel={`Más ${etiqueta}`} onPress={() => onChange(Math.min(max, valor + 1))} style={st.masMenos}>
          <Text style={st.masMenosTexto}>+</Text>
        </Pressable>
      </View>
    </View>
  );
}

/* ───────────── 2. En juego ───────────── */

function EnJuego({ partida, onCambio }: { partida: Partida; onCambio: (p: Partida | null) => void }) {
  const { config, turnos: ts, tiros, voz, diana, hoja } = partida;
  const { width } = useWindowDimensions();
  const turno = ts[tiros.length];
  const nombre = config.nombres[turno.jugador];
  const marcador = clasificacion(config, ts, tiros);
  const pos = puestos(marcador);
  // Disparos de este tirador en la serie en curso, para verlos según entran.
  const enSerie = tiros.filter((_, i) => ts[i].jugador === turno.jugador && ts[i].serie === turno.serie);
  // Impactos que ya están en la hoja puesta (de cualquier tirador): la cámara no los vuelve a contar.
  const enHoja = tiros.filter((d) => d.hoja === hoja && d.pos);

  // En orden consecutivo, al cambiar de tirador la cámara espera a que el nuevo diga que está listo:
  // mientras se cambian de puesto (y se toca el catalejo) no se apunta nada.
  const claveTurno = `${turno.jugador}-${turno.serie}`;
  const [listo, setListo] = useState<string | null>(null);
  const enPausa = config.orden === 'consecutivo' && listo !== claveTurno;
  const deshacer = () => onCambio({ ...partida, tiros: tiros.slice(0, -1) });

  const apuntar = (tiro: Tiro) => {
    if (enPausa) return;
    const nuevos = [...tiros, tiro];
    onCambio({ ...partida, tiros: nuevos });
    if (!voz) return;
    const sig = ts[nuevos.length];
    const valor = tiro.x ? 'X' : tiro.valor === 0 ? 'Fuera' : String(tiro.valor);
    if (!sig) decir(`${valor}. Fin de la tirada.`);
    else if (sig.jugador !== turno.jugador) decir(`${valor}. Turno de ${config.nombres[sig.jugador]}.`);
    else decir(valor);
  };

  const ultimo = enSerie[enSerie.length - 1];
  const textoMarcador = `${nombre} · Serie ${turno.serie}/${config.series} · Disparo ${turno.disparo}/${config.disparosPorSerie}${ultimo ? ` · Último ${ultimo.x ? 'X' : ultimo.valor}` : ''}`;

  return (
    <Screen
      title={`Turno de ${nombre}`}
      kicker={`Serie ${turno.serie}/${config.series} · Disparo ${turno.disparo}/${config.disparosPorSerie}`}
      back="/entrenar"
    >
      <View style={[st.turno, { borderColor: colorDe(turno.jugador) }]}>
        <View style={[st.punto, { backgroundColor: colorDe(turno.jugador), width: 16, height: 16, borderRadius: 8 }]} />
        <Text style={[s.text, { flex: 1, fontWeight: '800' }]}>Dispara {nombre}: sus impactos salen en este color</Text>
      </View>
      <CamaraDiana
        key={`amigos-${hoja}`}
        activo={!enPausa}
        pausa={enPausa ? { texto: `Turno de ${nombre}`, boton: 'Listo, a disparar', onSeguir: () => setListo(claveTurno) } : undefined}
        onDeshacer={tiros.length > 0 ? deshacer : undefined}
        modelo={diana.modelo}
        calibre={diana.calibre}
        alto={Math.round(Math.min(width, 480) * 0.75)}
        disparos={enHoja.map((d) => ({ x: d.pos!.x, y: d.pos!.y, valor: d.valor, color: colorDe(ts[tiros.indexOf(d)].jugador) }))}
        marcador={textoMarcador}
        serie={turno.serie}
        onBorrar={(n) => {
          // Se puede quitar cualquier marca que no fue un disparo: los apuntados después se corren un
          // turno atrás, que es donde tocaban (la marca falsa había adelantado el turno).
          const falso = enHoja[n];
          if (falso) onCambio({ ...partida, tiros: tiros.filter((t) => t !== falso) });
        }}
        onImpacto={(x, y) => apuntar({ ...tiroEnDiana(x, y, diana.calibre, diana.modelo), hoja })}
      />
      <Text style={[s.muted, { fontSize: 12, textAlign: 'center' }]}>
        ¿Una marca que no era un disparo? Toca «Deshacer» o mantén pulsado el punto en la imagen.
      </Text>
      <Pressable onPress={() => onCambio({ ...partida, hoja: hoja + 1 })} style={st.anadir} hitSlop={8}>
        <Text style={st.enlace}>He puesto una hoja nueva</Text>
      </Pressable>

      <View style={st.linea}>
        {Array.from({ length: config.disparosPorSerie }, (_, j) => {
          const t = enSerie[j];
          return (
            <View key={j} style={[st.hueco, t && st.huecoLleno, j === turno.disparo - 1 && st.huecoActual]}>
              <Text style={st.huecoValor}>{t ? (t.x ? 'X' : t.valor) : ''}</Text>
              <Text style={st.huecoNum}>{j + 1}</Text>
            </View>
          );
        })}
      </View>

      {tiros.length > 0 && (
        <Pressable onPress={deshacer} style={st.anadir} hitSlop={8}>
          <Text style={st.enlace}>Deshacer el último disparo ({config.nombres[ts[tiros.length - 1].jugador]})</Text>
        </Pressable>
      )}

      <Card style={{ gap: 2 }}>
        <Text style={[st.etiqueta, { marginTop: 0, marginBottom: space.xs }]}>Marcador</Text>
        {marcador.map((j, i) => (
          <View key={j.jugador} style={[st.filaMarcador, j.jugador === turno.jugador && st.filaActual]}>
            <Text style={[s.text, { width: 26, fontWeight: '800' }]}>{pos[i]}.</Text>
            <View style={[st.punto, { backgroundColor: colorDe(j.jugador) }]} />
            <Text style={[s.text, { flex: 1 }, j.jugador === turno.jugador && { color: colors.accent, fontWeight: '800' }]} numberOfLines={1}>
              {j.nombre}
            </Text>
            <Text style={st.puntos}>{j.total}</Text>
            <Text style={[s.muted, { width: 44, textAlign: 'right' }]}>{j.equis} X</Text>
          </View>
        ))}
      </Card>

      <Button
        title="Terminar la tirada"
        variant="secondary"
        onPress={() =>
          confirmar('¿Terminar la tirada?', 'Se pierden los disparos apuntados.', () => {
            onCambio(null);
            router.replace('/entrenar');
          }, 'Terminar')
        }
      />
    </Screen>
  );
}

/* ───────────── 3. Resultado ───────────── */

function Resultado({ partida, onOtra, onNueva, onDeshacer }: {
  partida: Partida; onOtra: () => void; onNueva: () => void; onDeshacer: () => void;
}) {
  const store = useStore();
  const { config, turnos: ts, tiros, diana } = partida;
  const marcador = clasificacion(config, ts, tiros);
  const pos = puestos(marcador);
  const { width } = useWindowDimensions();
  const { armas, sesiones } = store.datos;
  const ultima = [...sesiones].sort((a, b) => b.fecha.localeCompare(a.fecha))[0]?.armaId;
  const propio = config.nombres.findIndex((n) => n.toLowerCase() === store.datos.nombre?.trim().toLowerCase());
  const [quien, setQuien] = useState(String(propio >= 0 ? propio : 0));
  const [armaId, setArmaId] = useState<string | undefined>(armas.find((a) => a.id === ultima)?.id ?? armas[0]?.id);
  const ganador = marcador[0];
  const empate = pos[1] === 1;

  return (
    <Screen title="Clasificación" kicker="Tirada con amigos" back="/entrenar">
      <Card style={{ alignItems: 'center', gap: 4, borderColor: colors.accent }}>
        <Icon name="target" size={34} color={colors.accent} />
        <Text style={st.ganador}>{empate ? 'Empate' : ganador.nombre}</Text>
        <Text style={s.muted}>
          {empate ? `${ganador.total} puntos y ${ganador.equis} X` : `Gana con ${ganador.total} puntos`} · {config.series}×{config.disparosPorSerie} ·{' '}
          {config.orden === 'consecutivo' ? 'consecutivo' : 'alterno'}
        </Text>
      </Card>

      <Card style={{ alignItems: 'center', gap: space.sm }}>
        <Text style={[st.etiqueta, { marginTop: 0 }]}>Todos los impactos</Text>
        <Diana
          tamano={Math.min(width - 4 * space.lg, 340)}
          modelo={diana.modelo}
          calibre={diana.calibre}
          disparos={tiros
            .map((d, i) => ({ d, jugador: ts[i].jugador }))
            .filter(({ d }) => d.pos)
            .map(({ d, jugador }) => ({ x: d.pos!.x, y: d.pos!.y, valor: d.valor, color: colorDe(jugador) }))}
        />
        <View style={st.leyenda}>
          {config.nombres.map((n, k) => (
            <View key={k} style={st.leyendaItem}>
              <View style={[st.punto, { backgroundColor: colorDe(k) }]} />
              <Text style={s.muted}>{n}</Text>
            </View>
          ))}
        </View>
      </Card>

      {marcador.map((j, i) => (
        <Card key={j.jugador} style={{ gap: space.xs, borderColor: colorDe(j.jugador) }}>
          <View style={st.filaMarcador}>
            <Text style={[st.puesto, pos[i] === 1 && { color: colors.green }]}>{pos[i]}.º</Text>
            <View style={[st.punto, { backgroundColor: colorDe(j.jugador) }]} />
            <Text style={[s.h2, { flex: 1 }]} numberOfLines={1}>{j.nombre}</Text>
            <Text style={st.puntosGrande}>{j.total}</Text>
          </View>
          <Text style={s.muted}>
            Media {formatoMedia(j.media)} · {j.equis} X · {j.dieces} dieces
          </Text>
          {
            <View style={{ alignItems: 'center', marginVertical: space.xs }}>
              <Diana
                tamano={Math.min(width - 4 * space.lg, 260)}
                modelo={diana.modelo}
                calibre={diana.calibre}
                disparos={tiros
                  .filter((d, i) => ts[i].jugador === j.jugador && d.pos)
                  .map((d) => ({ x: d.pos!.x, y: d.pos!.y, valor: d.valor, color: colorDe(j.jugador) }))}
              />
            </View>
          }
          {j.porSerie.map((vs, k) => (
            <Text key={k} style={[s.muted, { fontSize: 12 }]}>
              Serie {k + 1}: {vs.reduce((t, v) => t + v, 0)} ({vs.join(' · ')})
            </Text>
          ))}
        </Card>
      ))}

      {armas.length > 0 && (
        <Card style={{ gap: space.md, borderColor: colors.accent }}>
          <Text style={s.text}>¿Guardar los disparos de un tirador como entrenamiento? Contarán para la limpieza del arma.</Text>
          <Text style={st.etiqueta}>Tirador</Text>
          <Chips opciones={config.nombres.map((n, i) => ({ value: String(i), label: n }))} valor={quien} onChange={setQuien} />
          <Text style={st.etiqueta}>Arma</Text>
          <Chips opciones={armas.map((a) => ({ value: a.id, label: `${a.marca} ${a.modelo}`.trim() }))} valor={armaId} onChange={setArmaId} />
          <Button
            title="Guardar como entrenamiento"
            onPress={() => {
              if (!armaId) return;
              const j = Number(quien);
              const porSerie = Array.from({ length: config.series }, (_, k) =>
                tiros.filter((_, i) => ts[i].jugador === j && ts[i].serie === k + 1),
              );
              const id = store.guardarSesionTerminada({
                armaId,
                modalidad: 'Otra',
                distancia: 25,
                municion: '',
                disparosPorSerie: config.disparosPorSerie,
                seriesPrevistas: config.series,
                registro: 'camara',
                diana: diana.modelo.id,
                calibreMm: diana.calibre,
                series: porSerie.map((xs) => ({
                  disparos: xs.map((t) => (t.pos ? { x: t.pos.x, y: t.pos.y, valor: t.valor } : { x: 0, y: 0, valor: t.valor, sinPosicion: true })),
                })),
              });
              router.replace(`/sesion/${id}`);
            }}
          />
        </Card>
      )}

      <Button title="Revancha (mismos tiradores)" onPress={onOtra} />
      <Button title="Nueva tirada" variant="secondary" onPress={onNueva} />
      <Pressable onPress={onDeshacer} style={st.anadir} hitSlop={8}>
        <Text style={st.enlace}>Deshacer el último disparo</Text>
      </Pressable>
    </Screen>
  );
}

const st = StyleSheet.create({
  etiqueta: { color: colors.textMuted, fontSize: 12, fontWeight: '800', letterSpacing: 1, textTransform: 'uppercase', marginTop: space.sm },
  filaNombre: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  input: {
    flex: 1, backgroundColor: colors.card, borderColor: colors.border, borderWidth: 1, borderRadius: radius.md,
    color: colors.text, paddingHorizontal: space.md, paddingVertical: 12, fontSize: 15,
  },
  numero: { width: 30, height: 30, borderRadius: 15, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' },
  punto: { width: 12, height: 12, borderRadius: 6, borderWidth: 1.5, borderColor: '#fff' },
  turno: { flexDirection: 'row', alignItems: 'center', gap: space.sm, borderWidth: 2, borderRadius: radius.md, padding: space.md, backgroundColor: colors.card },
  leyenda: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: space.md },
  leyendaItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  numeroTexto: { color: '#fff', fontWeight: '900' },
  anadir: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: space.sm },
  enlace: { color: colors.accent, fontWeight: '700', textAlign: 'center', fontSize: 14 },
  contadores: { flexDirection: 'row', gap: space.sm },
  contador: { flex: 1, backgroundColor: colors.card, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, padding: space.md, gap: 6 },
  contadorFila: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  contadorValor: { color: colors.text, fontSize: 26, fontWeight: '900', fontVariant: ['tabular-nums'] },
  masMenos: { width: 38, height: 38, borderRadius: 12, backgroundColor: colors.cardAlt, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  masMenosTexto: { color: colors.text, fontSize: 22, fontWeight: '800' },
  teclado: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  tecla: {
    flexBasis: '22%', flexGrow: 1, height: 62, borderRadius: radius.lg, alignItems: 'center', justifyContent: 'center',
    backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border,
  },
  teclaX: { backgroundColor: colors.accentDark, borderColor: colors.accentDark },
  teclaDiez: { backgroundColor: colors.accent, borderColor: colors.accent },
  teclaTexto: { color: colors.text, fontSize: 24, fontWeight: '800', fontVariant: ['tabular-nums'] },
  linea: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  hueco: {
    flexBasis: '8%', flexGrow: 1, alignItems: 'center', paddingVertical: 6, borderRadius: radius.md,
    borderWidth: 1, borderColor: colors.border, borderStyle: 'dashed',
  },
  huecoLleno: { borderStyle: 'solid', backgroundColor: colors.card },
  huecoActual: { borderColor: colors.green, borderStyle: 'solid' },
  huecoValor: { color: colors.text, fontSize: 17, fontWeight: '800', minHeight: 22, fontVariant: ['tabular-nums'] },
  huecoNum: { color: colors.textMuted, fontSize: 10 },
  filaMarcador: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: 6, paddingHorizontal: 6, borderRadius: radius.sm },
  filaActual: { backgroundColor: colors.cardAlt },
  puntos: { color: colors.text, fontSize: 18, fontWeight: '900', fontVariant: ['tabular-nums'] },
  puesto: { color: colors.text, fontSize: 20, fontWeight: '900', width: 40 },
  puntosGrande: { color: colors.green, fontSize: 26, fontWeight: '900', fontVariant: ['tabular-nums'] },
  ganador: { color: colors.text, fontSize: 26, fontWeight: '900', textAlign: 'center' },
});
