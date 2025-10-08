export const config = {
  runtime: 'edge',
};

/**
 * Edge Function for POST /generate-mcqs
 * Works exactly like your Node.js controller but optimized for Vercel Edge Runtime.
 */

const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
if (!GEMINI_API_KEY) {
  console.warn("Warning: GEMINI_API_KEY not set in environment variables");
}

const pakistanKeywords = [
  "pakistan","pakistani","karachi","lahore","islamabad","punjab","sindh","balochistan",
  "kpk","khyber pakhtunkhwa","sbp","secp","ecp","nab","ndma","suparco","cpec",
  "kashmir","afghanistan","saarc","oic","sco"
];

function cleanAIText(text) {
  if (!text) return text;
  let t = text.trim();
  if (t.startsWith("```json")) {
    t = t.replace(/^```json\s*/, "").replace(/\s*```$/, "");
  } else if (t.startsWith("```")) {
    t = t.replace(/^```\s*/, "").replace(/\s*```$/, "");
  }
  return t;
}

export default async function handler(req) {
  try {
    if (req.method !== "POST") {
      return new Response(JSON.stringify({ error: "Method not allowed" }), {
        status: 405,
        headers: { "Content-Type": "application/json" },
      });
    }

    const body = await req.json();
    const {
      subject,
      group,
      count,
      difficulty: reqDifficulty,
      pakistanOnly,
      pakistanOnlyStrict,
    } = body || {};

    // --- Validation ---
    if (!subject) {
      return new Response(JSON.stringify({ error: "Subject is required" }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      });
    }
    if (count !== 15) {
      return new Response(JSON.stringify({ error: "Count must be exactly 15" }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      });
    }
    if (!pakistanOnly) {
      return new Response(JSON.stringify({ error: "pakistanOnly must be true" }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      });
    }

    const groupClause = group ? ` in ${group}` : "";
    const difficulty = reqDifficulty || "Medium";

    const systemInstruction = `You are an expert MCQ generator for Pakistan's CSS (Central Superior Services) exam. You must generate high-quality, unambiguous, single-answer multiple-choice questions that are strictly Pakistan-centric. 

CRITICAL REQUIREMENTS:
1. ALL questions must be directly related to Pakistan - its history, culture, geography, society, economy, polity, constitution, governance, law, public administration, international relations (as they relate to Pakistan), security, foreign policy, regional affiliations (SAARC, OIC, SCO), CPEC, Kashmir, Afghanistan, climate/disaster profile, demographics, education, health, media, science & tech contributions, and notable Pakistani personalities/institutions.

2. For universal subjects (English, General Science, Philosophy, Psychology, Sociology, Physics, Chemistry, Math), you MUST frame questions in Pakistani contexts, examples, applications, case studies, curriculum standards, Pakistani scholars/scientists, national policies, local datasets/indicators, or Pakistani vernacular usage.

3. Each question must have exactly 4 options with exactly one unambiguous correct answer.

4. Use Pakistani institutions (SBP, SECP, ECP, NAB, NDMA, SUPARCO, etc.), Pakistani personalities, Pakistani laws, Pakistani geography, Pakistani history, Pakistani economy, Pakistani foreign relations.

5. For Current Affairs, focus on Pakistan-related developments that are verifiable for 12-24 months, avoid ephemeral breaking news.

6. Output ONLY valid JSON following the exact schema provided. No markdown, no commentary, no explanations outside the JSON structure.`;

    const userPrompt = `Generate exactly ${count} Pakistan-centric CSS exam style MCQs for the subject '${subject}'${groupClause}. Difficulty: ${difficulty}.

STRICT RULES:
- Each question must have exactly 4 options and exactly one correct answer
- Provide 'correctOptionIndex' (0, 1, 2, or 3)
- Every question must be directly relevant to Pakistan through specific Pakistani contexts, data, institutions, personalities, laws, policies, or international relations involving Pakistan
- For Current Affairs, choose widely verifiable Pakistan-related topics within the last 12-24 months
- Avoid ambiguity and trick wording
- Set 'region' to 'PK' for each question
- Output JSON only, no markdown or commentary

JSON Schema:
{
  "subject": "string",
  "group": "string (optional)",
  "count": 15,
  "pakistanOnly": true,
  "questions": [
    {
      "id": 1,
      "statement": "string",
      "options": ["string","string","string","string"],
      "correctOptionIndex": 0,
      "topic": "string (optional)",
      "difficulty": "Easy|Medium|Hard (optional)",
      "explanation": "string (optional)",
      "region": "PK"
    }
  ]
}

Fill 'id' from 1 to ${count}.`;

    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash-exp:generateContent?key=${GEMINI_API_KEY}`;

    const fetchResponse = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts: [{ text: userPrompt }] }],
        systemInstruction: { parts: [{ text: systemInstruction }] },
        generationConfig: {
          temperature: 0.2,
          topK: 40,
          topP: 0.95,
          maxOutputTokens: 8192,
        },
      }),
    });

    if (!fetchResponse.ok) {
      return new Response(
        JSON.stringify({ error: `Gemini API error: ${fetchResponse.status}` }),
        { status: 502, headers: { "Content-Type": "application/json" } }
      );
    }

    const data = await fetchResponse.json();
    if (!data.candidates || !data.candidates[0]?.content) {
      return new Response(
        JSON.stringify({ error: "Invalid response from Gemini API" }),
        { status: 502, headers: { "Content-Type": "application/json" } }
      );
    }

    let generatedText = data.candidates[0].content.parts[0].text;
    generatedText = cleanAIText(generatedText);

    let mcqData;
    try {
      mcqData = JSON.parse(generatedText);
    } catch {
      return new Response(
        JSON.stringify({ error: "Failed to parse AI response as JSON" }),
        { status: 502, headers: { "Content-Type": "application/json" } }
      );
    }

    if (
      !mcqData.questions ||
      !Array.isArray(mcqData.questions) ||
      mcqData.questions.length !== 15
    ) {
      return new Response(
        JSON.stringify({ error: "Invalid MCQ data structure" }),
        { status: 502, headers: { "Content-Type": "application/json" } }
      );
    }

    for (const question of mcqData.questions) {
      if (
        !question.statement ||
        !Array.isArray(question.options) ||
        question.options.length !== 4
      ) {
        return new Response(
          JSON.stringify({ error: "Invalid question structure" }),
          { status: 502, headers: { "Content-Type": "application/json" } }
        );
      }
      if (
        typeof question.correctOptionIndex !== "number" ||
        question.correctOptionIndex < 0 ||
        question.correctOptionIndex > 3
      ) {
        return new Response(
          JSON.stringify({ error: "Invalid correctOptionIndex" }),
          { status: 502, headers: { "Content-Type": "application/json" } }
        );
      }
    }

    const mcqResponse = {
      subject,
      group,
      count: 15,
      pakistanOnly: true,
      questions: mcqData.questions.map((q, idx) => ({
        id: idx + 1,
        statement: q.statement,
        options: q.options,
        correctOptionIndex: q.correctOptionIndex,
        topic: q.topic,
        difficulty: q.difficulty || difficulty,
        explanation: q.explanation,
        region: "PK",
      })),
    };

    return new Response(JSON.stringify(mcqResponse), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  } catch (err) {
    console.error("MCQ generation error:", err);
    return new Response(
      JSON.stringify({ error: "AI generation failed. Please try again." }),
      { status: 500, headers: { "Content-Type": "application/json" } }
    );
  }
}
