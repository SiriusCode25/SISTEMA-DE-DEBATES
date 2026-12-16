import { GoogleGenAI, Type } from '@google/genai';
import {
  buildFallbackAnalyticsInsight,
  type AdminPlatformAnalytics,
} from '../src/shared/rules';

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY no está configurada en el entorno del servidor. Configúrala en Settings > Secrets.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

const PRIMARY_MODEL = 'gemini-3.5-flash-lite';
const FALLBACK_MODEL = 'gemini-4-hydrogen';

async function generateWithRetry(
  ai: GoogleGenAI,
  params: Parameters<GoogleGenAI['models']['generateContent']>[0]
) {
  const modelsToTry = [PRIMARY_MODEL, PRIMARY_MODEL, FALLBACK_MODEL];
  let lastError: unknown;

  for (let i = 0; i < modelsToTry.length; i++) {
    try {
      return await ai.models.generateContent({
        ...params,
        model: modelsToTry[i],
      });
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      const isTransient = msg.includes('503') || msg.includes('429') || msg.includes('UNAVAILABLE');
      if (!isTransient && i > 0) break;
      await new Promise((r) => setTimeout(r, 400 * (i + 1)));
    }
  }
  throw lastError instanceof Error
    ? lastError
    : new Error('El servicio de Inteligencia Artificial no respondió a tiempo.');
}

export interface PeruvianCaseData {
  titulo: string;
  narracion_voz: string;
  contexto_hechos: string;
  postura_a_favor: string;
  postura_en_contra: string;
  leyes_en_conflicto: string[];
}

export interface VerdictData {
  winner_team: 'A' | 'B' | 'DRAW';
  score_a: number;
  score_b: number;
  resumen_fallo: string;
  fortalezas_a: string;
  fortalezas_b: string;
  fundamento_juridico: string;
  mejor_argumento: string;
}

export interface TacticalSkillResult {
  titulo_tactico: string;
  analisis: string;
  recomendacion: string;
  objecion_procede?: boolean;
}

export async function generateUniquePeruvianCase(
  legalBranch: string,
  recentTitles: string[],
  seed: number
): Promise<PeruvianCaseData> {
  const ai = getAiClient();
  const exclusionList =
    recentTitles.length > 0
      ? `Casos recientes PROHIBIDOS de repetir o parafrasear:\n- ${recentTitles.join('\n- ')}`
      : 'No hay casos previos registrados aún.';

  const prompt = `Eres un juez y divulgador jurídico peruano que explica los casos de forma súper clara, humana y cotidiana.
Genera un caso INÉDITO, CONTROVERSIAL, realista y ambientado en el Perú actual (Lima o provincias, con situaciones reales de la vida diaria en el Perú).
Rama jurídica seleccionada: ${legalBranch}.
Semilla aleatoria de unicidad: ${seed}.

${exclusionList}

Requisitos estrictos de lenguaje y claridad:
1. LENGUAJE COTIDIANO: Usa español claro, directo y fácil de entender para cualquier persona o estudiante, evitando tecnicismos rebuscados, latinismos o jerga jurídica difícil. Cuando menciones una ley, explica brevemente con palabras sencillas qué protege o qué prohíbe.
2. El título ("titulo") debe ser llamativo, claro, único y distinto a todos los casos previos.
3. "narracion_voz" debe tener de 3 a 4 oraciones pensadas para leerse en voz alta al abrir la sala: cuenta de manera emocionante el problema controversial del caso y anuncia claramente que el Equipo A defiende la postura A FAVOR y el Equipo B defiende la postura EN CONTRA.
4. "contexto_hechos" debe explicar con mucha claridad qué pasó exactamente, quiénes están en conflicto, cuál es la prueba o dato clave que genera polémica y por qué el caso divide opiniones, sin darle la razón anticipada a nadie.
5. "postura_a_favor" debe explicar de forma concreta y fácil qué tiene que argumentar, demostrar y pedir el Equipo A para ganar el debate.
6. "postura_en_contra" debe explicar de forma concreta y fácil qué tiene que argumentar, refutar y defender el Equipo B para ganar el debate.
7. "leyes_en_conflicto" debe listar entre 3 y 5 normas peruanas reales (Constitución del Perú, Código Penal, Código Civil, leyes laborales o fallos del Tribunal Constitucional), cada una acompañada de una explicación breve y cotidiana entre paréntesis de lo que significa.`;

  const response = await generateWithRetry(ai, {
    model: PRIMARY_MODEL,
    contents: prompt,
    config: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          titulo: { type: Type.STRING },
          narracion_voz: { type: Type.STRING },
          contexto_hechos: { type: Type.STRING },
          postura_a_favor: { type: Type.STRING },
          postura_en_contra: { type: Type.STRING },
          leyes_en_conflicto: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
        },
        required: [
          'titulo',
          'narracion_voz',
          'contexto_hechos',
          'postura_a_favor',
          'postura_en_contra',
          'leyes_en_conflicto',
        ],
      },
    },
  });

  const text = (response.text ?? '').trim();
  if (!text) {
    throw new Error('Gemini no devolvió contenido al generar el expediente.');
  }
  return JSON.parse(text) as PeruvianCaseData;
}

export async function generateJudgeFlashQuestion(
  caseObj: PeruvianCaseData,
  messages: Array<{ sender_name: string; team: string; phase: number; content: string }>,
  strictness: string
): Promise<string> {
  const ai = getAiClient();
  const transcript =
    messages.length > 0
      ? messages
          .map((m) => `[Fase ${m.phase} · Equipo ${m.team} (${m.sender_name})]: ${m.content}`)
          .join('\n')
      : 'Las partes aún no presentaron argumentos extensos.';

  const prompt = `Eres el Juez Supremo de la Sala Digital en Perú (nivel de exigencia: ${strictness}).
Caso en debate: ${caseObj.titulo}
Hechos: ${caseObj.contexto_hechos}
Normas aplicables: ${caseObj.leyes_en_conflicto.join('; ')}

Transcripción de la audiencia hasta ahora:
${transcript}

Formula UNA única "Pregunta Relámpago" directa, incisiva y muy fácil de entender dirigida a ambas partes (sin favorecer a ninguna) que ponga a prueba las contradicciones o vacíos en lo que dijeron hasta ahora. Usa español claro y cotidiano (sin jerga técnica complicada), máximo 2 oraciones.`;

  const response = await generateWithRetry(ai, {
    model: PRIMARY_MODEL,
    contents: prompt,
  });

  const q = (response.text ?? '').trim();
  if (!q) {
    throw new Error('No se pudo generar la pregunta del Juez IA.');
  }
  return q;
}

export async function evaluateTacticalSkill(
  skillId: 'objection' | 'codes' | 'jurisprudence' | 'fallacy',
  caseObj: PeruvianCaseData,
  messages: Array<{ sender_name: string; team: string; phase: number; content: string }>,
  userTeam: 'A' | 'B'
): Promise<TacticalSkillResult> {
  const ai = getAiClient();
  const opponentTeam = userTeam === 'A' ? 'B' : 'A';
  const lastOpponentMsg = [...messages].reverse().find((m) => m.team === opponentTeam);
  const transcript = messages
    .slice(-8)
    .map((m) => `[Equipo ${m.team}]: ${m.content}`)
    .join('\n');

  const skillPrompts: Record<typeof skillId, string> = {
    objection: `Evalúa como Juez de Sala la última intervención del Equipo ${opponentTeam}: "${
      lastOpponentMsg?.content || 'Sin intervención previa del rival'
    }". Determina en lenguaje claro y cotidiano si cayó en contradicciones, desvió el tema o habló sin respaldo en la ley peruana. Sé breve y directo.`,
    codes: `Actúa como Asistente Práctico de Leyes del Perú para el Equipo ${userTeam} (${
      userTeam === 'A' ? caseObj.postura_a_favor : caseObj.postura_en_contra
    }). Indica 2 o 3 artículos reales de la Constitución, Código Penal, Código Civil o leyes peruanas aplicables a "${
      caseObj.titulo
    }" y explica con palabras sencillas cómo citarlos en su próximo turno.`,
    jurisprudence: `Actúa como Investigador Práctico de Casos Previos para el Equipo ${userTeam}. Sugiere un fallo o criterio conocido del Tribunal Constitucional o de la Corte Suprema del Perú aplicable a "${
      caseObj.titulo
    }" y explícalo en lenguaje cotidiano para que puedan usarlo fácilmente.`,
    fallacy: `Analiza en palabras sencillas la última intervención del Equipo ${opponentTeam}: "${
      lastOpponentMsg?.content || 'Sin intervención previa'
    }" frente a los hechos de "${
      caseObj.titulo
    }". Señala qué punto débil o contradicción debe atacar el Equipo ${userTeam} ahora mismo.`,
  };

  const prompt = `${skillPrompts[skillId]}

Contexto del caso:
${caseObj.contexto_hechos}
Últimas intervenciones:
${transcript || 'Audiencia recién iniciada.'}`;

  const response = await generateWithRetry(ai, {
    model: PRIMARY_MODEL,
    contents: prompt,
    config: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          titulo_tactico: { type: Type.STRING },
          analisis: { type: Type.STRING },
          recomendacion: { type: Type.STRING },
          objecion_procede: { type: Type.BOOLEAN },
        },
        required: ['titulo_tactico', 'analisis', 'recomendacion'],
      },
    },
  });

  const text = (response.text ?? '').trim();
  if (!text) {
    throw new Error('Gemini no pudo procesar la habilidad táctica.');
  }
  return JSON.parse(text) as TacticalSkillResult;
}

export async function generateFinalVerdict(
  caseObj: PeruvianCaseData,
  messages: Array<{ sender_name: string; team: string; phase: number; content: string; was_cut_off: number }>,
  strictness: string
): Promise<VerdictData> {
  const ai = getAiClient();
  const transcript =
    messages.length > 0
      ? messages
          .map(
            (m) =>
              `[Fase ${m.phase} | Equipo ${m.team} (${m.sender_name})${
                m.was_cut_off ? ' | CORTE POR TIEMPO' : ''
              }]: ${m.content}`
          )
          .join('\n')
      : 'Ningún equipo presentó alegatos escritos u orales.';

  const prompt = `Eres el Juez Supremo titular en IUS DEBATE PERÚ (criterio de evaluación: ${strictness}).
Debes emitir el VEREDICTO FINAL imparcial evaluando quién argumentó mejor, respondió con lógica, rebatió al rival, apoyó su postura en leyes peruanas y contestó la pregunta relámpago.

Caso: ${caseObj.titulo}
Hechos: ${caseObj.contexto_hechos}
Qué debía defender Equipo A (A Favor): ${caseObj.postura_a_favor}
Qué debía defender Equipo B (En Contra): ${caseObj.postura_en_contra}
Normas en conflicto: ${caseObj.leyes_en_conflicto.join('; ')}

Transcripción completa de la audiencia:
${transcript}

Reglas del veredicto:
- Si un equipo no participó o dejó casi todo vacío mientras el otro argumentó, debe perder claramente.
- Si ambos argumentaron sólidamente y hay empate real, puedes declarar 'DRAW', de lo contrario declara 'A' o 'B'.
- Asigna puntajes realistas de 0 a 100 en score_a y score_b.
- Redacta todos los campos en español claro, cotidiano y comprensible para cualquier persona, explicando con precisión por qué ganó o empató cada parte sin palabras rebuscadas.`;

  const response = await generateWithRetry(ai, {
    model: PRIMARY_MODEL,
    contents: prompt,
    config: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          winner_team: { type: Type.STRING, enum: ['A', 'B', 'DRAW'] },
          score_a: { type: Type.INTEGER },
          score_b: { type: Type.INTEGER },
          resumen_fallo: { type: Type.STRING },
          fortalezas_a: { type: Type.STRING },
          fortalezas_b: { type: Type.STRING },
          fundamento_juridico: { type: Type.STRING },
          mejor_argumento: { type: Type.STRING },
        },
        required: [
          'winner_team',
          'score_a',
          'score_b',
          'resumen_fallo',
          'fortalezas_a',
          'fortalezas_b',
          'fundamento_juridico',
          'mejor_argumento',
        ],
      },
    },
  });

  const text = (response.text ?? '').trim();
  if (!text) {
    throw new Error('Gemini no devolvió el veredicto final.');
  }
  return JSON.parse(text) as VerdictData;
}

export interface StrategicPairing {
  player_a_uid: string;
  player_b_uid: string;
  strategy_reason: string;
}

export interface StrategicBracketResult {
  ai_strategy_note: string;
  pairings: StrategicPairing[];
  bye_uid: string;
}

export async function generateSpecialEventCase(params: {
  legalBranch: string;
  eventTitle: string;
  complexity: string;
  recentTitles: string[];
  seed: number;
}): Promise<PeruvianCaseData> {
  const ai = getAiClient();
  const exclusionList =
    params.recentTitles.length > 0
      ? `Casos previos que NO debes repetir:\n- ${params.recentTitles.join('\n- ')}`
      : 'Sin casos previos.';

  const prompt = `Eres el Magistrado Organizador de Torneos Especiales de IUS DEBATE PERÚ.
Debes crear un "CASO FUERTE" inédito de altísimo impacto y enorme tensión moral/jurídica para el Evento Especial por Eliminación "${params.eventTitle}".
Rama jurídica: ${params.legalBranch}.
Nivel de intensidad: ${params.complexity}.
Semilla: ${params.seed}.

${exclusionList}

Requisitos obligatorios:
1. CASO FUERTE Y DILEMA REAL: Debe ser un dilema profundo, polémico y ambientado en el Perú actual (crisis institucional, colisión grave de derechos fundamentales, responsabilidad penal/civil o conflicto laboral/nacional de gran repercusión) que obligue a los mejores litigantes a dar el 100%.
2. LENGUAJE CLARO Y ACCESIBLE: Español directo, potente y fácil de entender sin latinismos oscuros, explicando con sencillez qué protege cada ley peruana citada.
3. "titulo": Impactante y cinematográfico.
4. "narracion_voz": 4 oraciones intensas para lectura en voz alta que abran la sala de torneo especial.
5. "contexto_hechos": Hechos detallados, prueba clave controvertida y consecuencias sociales o constitucionales para ambos lados.
6. "postura_a_favor" y "postura_en_contra": Posturas completamente equilibradas (50/50) y exigentes para Equipo A y Equipo B.
7. "leyes_en_conflicto": 4 a 6 normas reales peruanas con explicación sencilla entre paréntesis.`;

  const response = await generateWithRetry(ai, {
    model: PRIMARY_MODEL,
    contents: prompt,
    config: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          titulo: { type: Type.STRING },
          narracion_voz: { type: Type.STRING },
          contexto_hechos: { type: Type.STRING },
          postura_a_favor: { type: Type.STRING },
          postura_en_contra: { type: Type.STRING },
          leyes_en_conflicto: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
        },
        required: [
          'titulo',
          'narracion_voz',
          'contexto_hechos',
          'postura_a_favor',
          'postura_en_contra',
          'leyes_en_conflicto',
        ],
      },
    },
  });

  const text = (response.text ?? '').trim();
  if (!text) {
    throw new Error('Gemini no devolvió el caso especial.');
  }
  return JSON.parse(text) as PeruvianCaseData;
}

export async function generateStrategicTournamentBracket(params: {
  eventTitle: string;
  legalBranch: string;
  round: number;
  players: Array<{ uid: string; username: string; rank_title: string; points: number }>;
}): Promise<StrategicBracketResult> {
  const uniquePlayers = params.players.filter(
    (p, idx, arr) => p.uid && arr.findIndex((x) => x.uid === p.uid) === idx
  );
  if (uniquePlayers.length < 2) {
    throw new Error('Se necesitan al menos 2 participantes aprobados para emparejar una ronda.');
  }

  const playerIds = new Set(uniquePlayers.map((p) => p.uid));
  const ai = getAiClient();

  const rosterLines = uniquePlayers
    .map(
      (p) =>
        `- uid: "${p.uid}" | @${p.username} | rango: ${p.rank_title} | puntaje: ${p.points}`
    )
    .join('\n');

  const prompt = `Eres el Director Estratégico de Llaves (IA) del Torneo por Eliminación "${params.eventTitle}" (Rama: ${params.legalBranch}, Ronda ${params.round}).
Participantes habilitados para esta ronda (${uniquePlayers.length}):
${rosterLines}

Tu misión:
1. Empareja estratégicamente a los participantes en duelos 1v1 para maximizar la competitividad del torneo (evitando eliminar prematuramente a los puntajes más altos entre sí en primeras rondas cuando haya más de 2 jugadores, o creando choques de estilos/rangos equilibrados).
2. Cada uid debe aparecer UNA sola vez en toda la ronda.
3. Si la cantidad de participantes es impar, asigna exactamente UN participante con pase directo ("bye_uid") — idealmente el mejor puntaje o líder estratégico — y explica por qué. Si es par, "bye_uid" debe ser "".
4. Devuelve cada cruce con "player_a_uid", "player_b_uid" y una breve "strategy_reason" en español (máximo 160 caracteres) explicando la razón táctica del duelo.
5. Incluye "ai_strategy_note" (máximo 250 caracteres) resumiendo la estrategia general de la ronda.`;

  let rawResult: StrategicBracketResult | null = null;
  try {
    const response = await generateWithRetry(ai, {
      model: PRIMARY_MODEL,
      contents: prompt,
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            ai_strategy_note: { type: Type.STRING },
            bye_uid: { type: Type.STRING },
            pairings: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  player_a_uid: { type: Type.STRING },
                  player_b_uid: { type: Type.STRING },
                  strategy_reason: { type: Type.STRING },
                },
                required: ['player_a_uid', 'player_b_uid', 'strategy_reason'],
              },
            },
          },
          required: ['ai_strategy_note', 'bye_uid', 'pairings'],
        },
      },
    });
    const text = (response.text ?? '').trim();
    if (text) {
      rawResult = JSON.parse(text) as StrategicBracketResult;
    }
  } catch {
    rawResult = null;
  }

  // Deterministic validation & repair so every valid participant is cleanly paired once
  const used = new Set<string>();
  const validPairings: StrategicPairing[] = [];
  let byeUid = '';

  if (rawResult && Array.isArray(rawResult.pairings)) {
    for (const pair of rawResult.pairings) {
      const a = String(pair.player_a_uid || '').trim();
      const b = String(pair.player_b_uid || '').trim();
      if (a && b && a !== b && playerIds.has(a) && playerIds.has(b) && !used.has(a) && !used.has(b)) {
        used.add(a);
        used.add(b);
        validPairings.push({
          player_a_uid: a,
          player_b_uid: b,
          strategy_reason: String(pair.strategy_reason || 'Cruce estratégico asignado por el Tribunal IA.').slice(0, 480),
        });
      }
    }
    if (
      uniquePlayers.length % 2 === 1 &&
      rawResult.bye_uid &&
      playerIds.has(rawResult.bye_uid) &&
      !used.has(rawResult.bye_uid)
    ) {
      byeUid = rawResult.bye_uid;
      used.add(byeUid);
    }
  }

  // Pair any remaining participants deterministically by points (highest vs lowest)
  const remaining = uniquePlayers
    .filter((p) => !used.has(p.uid))
    .sort((a, b) => b.points - a.points);

  if (remaining.length % 2 === 1 && !byeUid) {
    const byePlayer = remaining.shift()!;
    byeUid = byePlayer.uid;
  }

  while (remaining.length >= 2) {
    const high = remaining.shift()!;
    const low = remaining.pop()!;
    validPairings.push({
      player_a_uid: high.uid,
      player_b_uid: low.uid,
      strategy_reason: `Duelo sembrado: @${high.username} (${high.points} pts) vs @${low.username} (${low.points} pts).`,
    });
  }

  return {
    ai_strategy_note:
      (rawResult?.ai_strategy_note || '').trim().slice(0, 950) ||
      `Llave estratégica de Ronda ${params.round} generada para ${uniquePlayers.length} litigantes.`,
    pairings: validPairings,
    bye_uid: byeUid,
  };
}

export interface AdminAnalyticsInsightResult {
  interpretacion_estadistica: string;
  guion_narrador: string;
  recomendaciones_diarias: string[];
  ideas_eventos_especiales: Array<{
    titulo: string;
    rama: string;
    complejidad: 'ALTO IMPACTO' | 'CRISIS CONSTITUCIONAL' | 'SUPREMO';
    premio_sugerido: string;
    motivo: string;
  }>;
}

export async function generateAdminAnalyticsInsight(
  analytics: AdminPlatformAnalytics
): Promise<AdminAnalyticsInsightResult> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    return buildFallbackAnalyticsInsight(analytics);
  }

  const ai = getAiClient();
  const resumenDatos = JSON.stringify(analytics);
  const promptText = `Analiza estas métricas reales de la plataforma IUS DEBATE PERÚ y explícalas de la manera MÁS CLARA, SENCILLA Y FÁCIL DE ENTENDER para cualquier persona (sin palabras técnicas ni estadísticas enredadas):
1. "interpretacion_estadistica": Explica en 2 párrafos muy claros qué significan estos números hoy: cuántos jugadores activos hay, cómo van sus puntajes y rangos, qué ramas se juegan más y cuáles necesitan más movimiento.
2. "guion_narrador": Un guion amigable, natural y motivador de 4 a 5 oraciones listas para ser leídas en voz alta al Administrador apenas entra al panel, resumiendo los datos clave de forma comprensible y directa.
3. "recomendaciones_diarias": 4 consejos prácticos y concretos para aplicar hoy que hagan el juego de debates más divertido, retador y con más participantes.
4. "ideas_eventos_especiales": Exactamente 2 propuestas concretas de Eventos Especiales por eliminación basadas en las ramas que más conviene impulsar hoy (cada una con titulo, rama entre [Penal, Civil, Constitucional, Laboral, Controversia Nacional], complejidad entre [ALTO IMPACTO, CRISIS CONSTITUCIONAL, SUPREMO], premio_sugerido y motivo).

Métricas reales de la plataforma:
${resumenDatos}`;

  const modelsToTry = [PRIMARY_MODEL, PRIMARY_MODEL, FALLBACK_MODEL];

  for (let i = 0; i < modelsToTry.length; i++) {
    try {
      const interaction = await ai.interactions.create({
        model: modelsToTry[i],
        store: false,
        system_instruction:
          'Eres el Analista y Narrador Oficial de IUS DEBATE PERÚ. Explicas estadísticas de forma humana, directa y súper fácil de entender en español claro de Perú.',
        input: promptText,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              interpretacion_estadistica: { type: 'string' },
              guion_narrador: { type: 'string' },
              recomendaciones_diarias: {
                type: 'array',
                items: { type: 'string' },
              },
              ideas_eventos_especiales: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    titulo: { type: 'string' },
                    rama: { type: 'string' },
                    complejidad: {
                      type: 'string',
                      enum: ['ALTO IMPACTO', 'CRISIS CONSTITUCIONAL', 'SUPREMO'],
                    },
                    premio_sugerido: { type: 'string' },
                    motivo: { type: 'string' },
                  },
                  required: ['titulo', 'rama', 'complejidad', 'premio_sugerido', 'motivo'],
                },
              },
            },
            required: [
              'interpretacion_estadistica',
              'guion_narrador',
              'recomendaciones_diarias',
              'ideas_eventos_especiales',
            ],
          },
        },
      });

      const rawText = (interaction.output_text ?? '').trim();
      if (rawText) {
        const parsed = JSON.parse(rawText) as AdminAnalyticsInsightResult;
        if (parsed.interpretacion_estadistica && parsed.guion_narrador) {
          return parsed;
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const isTransient = msg.includes('503') || msg.includes('429') || msg.includes('UNAVAILABLE');
      if (isTransient && i < modelsToTry.length - 1) {
        await new Promise((r) => setTimeout(r, 500 * (i + 1)));
      }
    }
  }

  // Secondary JSON generation fallback via models.generateContent before metric-driven fallback
  try {
    const response = await generateWithRetry(ai, {
      model: PRIMARY_MODEL,
      contents: promptText,
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            interpretacion_estadistica: { type: Type.STRING },
            guion_narrador: { type: Type.STRING },
            recomendaciones_diarias: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            ideas_eventos_especiales: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  titulo: { type: Type.STRING },
                  rama: { type: Type.STRING },
                  complejidad: {
                    type: Type.STRING,
                    enum: ['ALTO IMPACTO', 'CRISIS CONSTITUCIONAL', 'SUPREMO'],
                  },
                  premio_sugerido: { type: Type.STRING },
                  motivo: { type: Type.STRING },
                },
                required: ['titulo', 'rama', 'complejidad', 'premio_sugerido', 'motivo'],
              },
            },
          },
          required: [
            'interpretacion_estadistica',
            'guion_narrador',
            'recomendaciones_diarias',
            'ideas_eventos_especiales',
          ],
        },
      },
    });
    const text = (response.text ?? '').trim();
    if (text) {
      const parsed = JSON.parse(text) as AdminAnalyticsInsightResult;
      if (parsed.interpretacion_estadistica && parsed.guion_narrador) {
        return parsed;
      }
    }
  } catch {
    // Fall through cleanly to local plain-Spanish analytical fallback
  }

  return buildFallbackAnalyticsInsight(analytics);
}



