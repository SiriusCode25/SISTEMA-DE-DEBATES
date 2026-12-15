import { GoogleGenAI, Type } from '@google/genai';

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
