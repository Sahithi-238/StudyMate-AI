from flask import Flask, render_template, request, jsonify
from dotenv import load_dotenv
from google import genai
from google.genai import types
import os
import json
import re
import uuid
import tempfile

load_dotenv()

app = Flask(__name__)
app.secret_key = os.getenv("FLASK_SECRET_KEY", "studymate-local-secret-key")
app.config["MAX_CONTENT_LENGTH"] = 15 * 1024 * 1024

api_key = os.getenv("GEMINI_API_KEY")
if not api_key:
    raise RuntimeError("GEMINI_API_KEY is missing from your .env file")

client = genai.Client(api_key=api_key)

# Fast text model by default. You can override it in .env.
TEXT_MODEL = os.getenv("GEMINI_TEXT_MODEL", "gemini-3.6-flash")

EXAMS = {}
QUIZZES = {}


def find_model():
    """Use the configured fast model when possible, with a safe fallback."""
    preferred = [
        TEXT_MODEL,
    ]

    try:
        available = []
        for model in client.models.list():
            name = model.name or ""
            if name.startswith("models/"):
                name = name[7:]
            actions = getattr(model, "supported_actions", []) or []
            if "generateContent" in actions:
                available.append(name)

        print("\nAvailable text-generation models:")
        for name in available:
            print(" -", name)

        for name in preferred:
            if name in available:
                print("\nUsing text model:", name)
                return name

        for name in available:
            if "flash" in name.lower() and "image" not in name.lower():
                print("\nUsing available Flash model:", name)
                return name

    except Exception as exc:
        print("\nCould not list Gemini models:")
        print(repr(exc))

    print("\nUsing configured fallback text model:", TEXT_MODEL)
    return TEXT_MODEL


MODEL = find_model()


def parse_json(text):
    if not text:
        raise ValueError("Gemini returned an empty response.")

    cleaned = text.strip()
    cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned, flags=re.I)
    cleaned = re.sub(r"\s*```$", "", cleaned).strip()

    try:
        return json.loads(cleaned)
    except json.JSONDecodeError:
        pass

    start = cleaned.find("{")
    end = cleaned.rfind("}")
    if start != -1 and end > start:
        try:
            return json.loads(cleaned[start:end + 1])
        except json.JSONDecodeError:
            pass

    start = cleaned.find("[")
    end = cleaned.rfind("]")
    if start != -1 and end > start:
        try:
            return json.loads(cleaned[start:end + 1])
        except json.JSONDecodeError:
            pass

    raise ValueError("Could not understand Gemini JSON response.")


def fast_text_config(json_mode=False, think_harder=False):
    """Default mode uses no thinking for faster answers.

    Think harder is optional and uses a small reasoning budget on Gemini 2.5.
    """
    kwargs = {}

    if json_mode:
        kwargs["response_mime_type"] = "application/json"

    # Gemini 2.5 supports thinking_budget. 0 is fastest.
    if "2.5" in MODEL:
        kwargs["thinking_config"] = types.ThinkingConfig(
            thinking_budget=1024 if think_harder else 0
        )

    return types.GenerateContentConfig(**kwargs)


def generate_text(prompt, think_harder=False):
    response = client.models.generate_content(
        model=MODEL,
        contents=prompt,
        config=fast_text_config(think_harder=think_harder),
    )
    return response.text or "Sorry, I could not generate a response."


def generate_json(prompt, think_harder=False):
    response = client.models.generate_content(
        model=MODEL,
        contents=prompt,
        config=fast_text_config(json_mode=True, think_harder=think_harder),
    )
    return parse_json(response.text)


def clean_response_text(text):
    """Return clean plain text without Markdown heading/bold markers."""
    if not text:
        return ""

    cleaned = str(text)
    cleaned = re.sub(r"^\s*#{1,6}\s*", "", cleaned, flags=re.MULTILINE)
    cleaned = re.sub(r"\*\*(.*?)\*\*", r"\1", cleaned, flags=re.DOTALL)
    cleaned = re.sub(r"__(.*?)__", r"\1", cleaned, flags=re.DOTALL)
    return cleaned.strip()


def conversation_context(history):
    if not isinstance(history, list):
        return ""

    cleaned = []
    for item in history[-8:]:
        if not isinstance(item, dict):
            continue
        role = "Student" if item.get("role") == "user" else "StudyMate AI"
        text = str(item.get("text", "")).strip()
        if text:
            cleaned.append(f"{role}: {text[:3000]}")

    if not cleaned:
        return ""

    return "\n\nPrevious conversation:\n" + "\n".join(cleaned)


def generate_exam_batch(topic, previous_questions=None):
    previous_questions = previous_questions or []
    previous_text = "\n".join(
        f"- {q['question']}" for q in previous_questions[-20:]
    )

    avoid_text = (
        "There are no previous questions."
        if not previous_text
        else "Do NOT repeat or closely rephrase these previous questions:\n" + previous_text
    )

    prompt = f"""
You are StudyMate AI, a college exam question generator.

Topic: {topic}

Generate EXACTLY 10 college-level theory exam questions.

Rules:
- Exactly 10 questions.
- Mix easy, medium and difficult questions.
- Make them useful for exam preparation.
- Do not give answers in the question text.
- Each question must have marks (prefer 5 or 10).
- Internally provide a model_answer and evaluation_points.
- Return ONLY valid JSON.
- The JSON must contain exactly 10 objects in questions.

{avoid_text}

Use this structure:
{{
  "questions": [
    {{
      "id": 1,
      "question": "Question here",
      "marks": 5,
      "model_answer": "Correct answer",
      "evaluation_points": ["Point 1", "Point 2"]
    }}
  ]
}}
"""

    result = generate_json(prompt)
    questions = result.get("questions", [])

    if len(questions) != 10:
        raise ValueError(
            f"Gemini returned {len(questions)} exam questions instead of 10."
        )

    for index, question in enumerate(questions, start=1):
        question["id"] = index

    return questions


def generate_quiz_batch(topic, previous_questions=None):
    previous_questions = previous_questions or []
    previous_text = "\n".join(
        f"- {q['question']}" for q in previous_questions[-20:]
    )

    avoid_text = (
        "There are no previous questions."
        if not previous_text
        else "Do NOT repeat or closely rephrase these previous questions:\n" + previous_text
    )

    prompt = f"""
You are StudyMate AI, a college quiz generator.

Topic: {topic}

Generate EXACTLY 10 multiple-choice questions.

Rules:
- Exactly 10 questions.
- Exactly 4 options per question.
- Exactly one option is correct.
- Mix easy, medium and difficult questions.
- Do not reveal answers outside the JSON.
- Include a short explanation for each correct answer.
- Return ONLY valid JSON.

{avoid_text}

Use this structure:
{{
  "questions": [
    {{
      "id": 1,
      "question": "Question here",
      "options": ["Option A", "Option B", "Option C", "Option D"],
      "correct_answer": "Option A",
      "explanation": "Why this is correct."
    }}
  ]
}}
"""

    result = generate_json(prompt)
    questions = result.get("questions", [])

    if len(questions) != 10:
        raise ValueError(
            f"Gemini returned {len(questions)} quiz questions instead of 10."
        )

    for index, question in enumerate(questions, start=1):
        question["id"] = index

    return questions


def public_exam_questions(questions):
    return [
        {
            "id": q["id"],
            "question": q["question"],
            "marks": q["marks"],
        }
        for q in questions
    ]


def public_quiz_questions(questions):
    return [
        {
            "id": q["id"],
            "question": q["question"],
            "options": q["options"],
        }
        for q in questions
    ]


@app.route("/")
def home():
    return render_template("index.html")


@app.route("/chat", methods=["POST"])
def chat():
    try:
        message = request.form.get("message", "").strip()
        history_raw = request.form.get("history", "[]")
        think_harder = request.form.get("think_harder", "false").lower() == "true"
        uploaded_file = request.files.get("file")

        try:
            history = json.loads(history_raw)
        except json.JSONDecodeError:
            history = []

        if not message and not uploaded_file:
            return jsonify({
                "reply": "Please enter a question or choose Photos/Files."
            }), 400

        system_instruction = """
You are StudyMate AI, a friendly college study assistant.

Rules:
1. Explain difficult topics in simple language.
2. Use examples whenever useful.
3. For exam answers, give clear exam-ready answers.
4. For summaries, be concise and organized.
5. If a photo/file is provided, understand it carefully before answering.
6. If a file contains a diagram, graph, handwritten question, table or code,
   explain what is visible and then explain the concept simply.
7. If the student asks for more about the same topic, continue from the
   previous conversation instead of starting unrelated content.
8. Never claim to see something that is not present in the uploaded material.
9. Be encouraging and student-friendly.
10. Keep answers reasonably concise unless the student asks for detail.
"""

        prompt = (
            system_instruction
            + conversation_context(history)
            + "\n\nCurrent student request:\n"
            + (message or "Please explain this uploaded file in simple words.")
        )

        contents = prompt

        if uploaded_file:
            # Use Gemini File API for documents/PDFs/images. This is more reliable
            # for document understanding than sending raw bytes as an inline Part.
            file_bytes = uploaded_file.read()
            original_name = uploaded_file.filename or "study_file"
            suffix = os.path.splitext(original_name)[1]

            # Preserve a useful extension so Gemini can identify the file type.
            if not suffix:
                mime_to_suffix = {
                    "application/pdf": ".pdf",
                    "text/plain": ".txt",
                    "text/markdown": ".md",
                    "text/csv": ".csv",
                    "application/json": ".json",
                    "text/html": ".html",
                    "text/css": ".css",
                    "text/javascript": ".js",
                    "application/javascript": ".js",
                }
                suffix = mime_to_suffix.get(
                    uploaded_file.mimetype or "",
                    ".bin",
                )

            temp_path = None
            try:
                with tempfile.NamedTemporaryFile(delete=False, suffix=suffix) as temp_file:
                    temp_file.write(file_bytes)
                    temp_path = temp_file.name

                gemini_file = client.files.upload(file=temp_path)
                contents = [gemini_file, prompt]
            finally:
                if temp_path and os.path.exists(temp_path):
                    os.remove(temp_path)

        reply = generate_text(prompt=contents, think_harder=think_harder)
        return jsonify({"reply": clean_response_text(reply)})

    except Exception as exc:
        print("\nGemini chat error:")
        print(repr(exc))
        return jsonify({
            "reply": "Sorry, something went wrong. Check the VS Code terminal for the exact error."
        }), 500


@app.route("/exam/generate", methods=["POST"])
def generate_exam():
    try:
        data = request.get_json(silent=True) or {}
        topic = str(data.get("topic", "")).strip()

        if not topic:
            return jsonify({"error": "Please enter an exam topic."}), 400

        questions = generate_exam_batch(topic)
        exam_id = str(uuid.uuid4())

        EXAMS[exam_id] = {
            "topic": topic,
            "questions": questions,
        }

        return jsonify({
            "success": True,
            "exam_id": exam_id,
            "topic": topic,
            "questions": public_exam_questions(questions),
        })

    except Exception as exc:
        print("\nExam generation error:")
        print(repr(exc))
        return jsonify({
            "error": "Could not generate exam questions. Please try again."
        }), 500


@app.route("/exam/more", methods=["POST"])
def more_exam():
    try:
        data = request.get_json(silent=True) or {}
        old_exam_id = str(data.get("exam_id", "")).strip()

        old_exam = EXAMS.get(old_exam_id)
        if not old_exam:
            return jsonify({
                "error": "The previous exam was not found. Please generate it again."
            }), 400

        # New batch = new exam session. This lets the student submit
        # the new 10 independently instead of accidentally submitting 20.
        new_questions = generate_exam_batch(
            old_exam["topic"],
            old_exam["questions"],
        )

        new_exam_id = str(uuid.uuid4())
        EXAMS[new_exam_id] = {
            "topic": old_exam["topic"],
            "questions": new_questions,
        }

        return jsonify({
            "success": True,
            "exam_id": new_exam_id,
            "topic": old_exam["topic"],
            "questions": public_exam_questions(new_questions),
        })

    except Exception as exc:
        print("\nMore exam questions error:")
        print(repr(exc))
        return jsonify({
            "error": "Could not generate more exam questions. Please try again."
        }), 500


@app.route("/exam/evaluate", methods=["POST"])
def evaluate_exam():
    try:
        data = request.get_json(silent=True) or {}
        exam_id = str(data.get("exam_id", "")).strip()
        student_answers = data.get("answers", [])

        exam = EXAMS.get(exam_id)
        if not exam:
            return jsonify({"error": "No exam found. Please generate it again."}), 400

        questions = exam["questions"]

        if len(student_answers) != len(questions):
            return jsonify({
                "error": f"Please answer all {len(questions)} questions before submitting."
            }), 400

        evaluation_data = []
        for index, question in enumerate(questions):
            answer = str(student_answers[index].get("answer", "")).strip()
            evaluation_data.append({
                "question_number": index + 1,
                "question": question["question"],
                "maximum_marks": question["marks"],
                "model_answer": question["model_answer"],
                "evaluation_points": question["evaluation_points"],
                "student_answer": answer,
            })

        prompt = f"""
You are an exam evaluator for StudyMate AI.

Evaluate every student answer carefully.
Give marks based on correctness, important concepts, completeness and relevance.
Do not be unnecessarily strict.

Return ONLY valid JSON with exactly {len(questions)} result objects.

Structure:
{{
  "results": [
    {{
      "question_number": 1,
      "marks_obtained": 4,
      "maximum_marks": 5,
      "status": "Correct",
      "student_answer": "Student answer",
      "correct_answer": "Correct answer",
      "explanation": "Short explanation"
    }}
  ],
  "total_marks": 20,
  "maximum_total_marks": 50,
  "overall_feedback": "Encouraging feedback"
}}

Exam data:
{json.dumps(evaluation_data, ensure_ascii=False)}
"""

        result = generate_json(prompt)
        results = result.get("results", [])

        if len(results) != len(questions):
            raise ValueError(
                f"Gemini returned {len(results)} evaluation results instead of {len(questions)}."
            )

        return jsonify({
            "success": True,
            "results": results,
            "total_marks": result.get("total_marks", 0),
            "maximum_total_marks": result.get(
                "maximum_total_marks",
                sum(q["marks"] for q in questions),
            ),
            "overall_feedback": result.get("overall_feedback", ""),
        })

    except Exception as exc:
        print("\nExam evaluation error:")
        print(repr(exc))
        return jsonify({
            "error": "Could not evaluate the exam. Please try again."
        }), 500


@app.route("/quiz/generate", methods=["POST"])
def generate_quiz():
    try:
        data = request.get_json(silent=True) or {}
        topic = str(data.get("topic", "")).strip()

        if not topic:
            return jsonify({"error": "Please enter a quiz topic."}), 400

        questions = generate_quiz_batch(topic)
        quiz_id = str(uuid.uuid4())

        QUIZZES[quiz_id] = {
            "topic": topic,
            "questions": questions,
        }

        return jsonify({
            "success": True,
            "quiz_id": quiz_id,
            "topic": topic,
            "questions": public_quiz_questions(questions),
        })

    except Exception as exc:
        print("\nQuiz generation error:")
        print(repr(exc))
        return jsonify({
            "error": "Could not generate quiz questions. Please try again."
        }), 500


@app.route("/quiz/more", methods=["POST"])
def more_quiz():
    try:
        data = request.get_json(silent=True) or {}
        old_quiz_id = str(data.get("quiz_id", "")).strip()

        old_quiz = QUIZZES.get(old_quiz_id)
        if not old_quiz:
            return jsonify({
                "error": "The previous quiz was not found. Please generate the quiz again."
            }), 400

        new_questions = generate_quiz_batch(
            old_quiz["topic"],
            old_quiz["questions"],
        )

        new_quiz_id = str(uuid.uuid4())
        QUIZZES[new_quiz_id] = {
            "topic": old_quiz["topic"],
            "questions": new_questions,
        }

        return jsonify({
            "success": True,
            "quiz_id": new_quiz_id,
            "topic": old_quiz["topic"],
            "questions": public_quiz_questions(new_questions),
        })

    except Exception as exc:
        print("\nMore quiz questions error:")
        print(repr(exc))
        return jsonify({
            "error": "Could not generate more quiz questions. Please try again."
        }), 500


@app.route("/quiz/evaluate", methods=["POST"])
def evaluate_quiz():
    try:
        data = request.get_json(silent=True) or {}
        quiz_id = str(data.get("quiz_id", "")).strip()
        student_answers = data.get("answers", [])

        quiz = QUIZZES.get(quiz_id)
        if not quiz:
            return jsonify({"error": "No quiz found. Please generate it again."}), 400

        questions = quiz["questions"]

        if len(student_answers) != len(questions):
            return jsonify({
                "error": f"Please answer all {len(questions)} quiz questions."
            }), 400

        results = []
        total_marks = 0

        for index, question in enumerate(questions):
            answer = str(student_answers[index].get("answer", "")).strip()
            correct = str(question["correct_answer"]).strip()
            is_correct = answer == correct
            marks = 1 if is_correct else 0
            total_marks += marks

            results.append({
                "question_number": index + 1,
                "question": question["question"],
                "student_answer": answer or "Not answered",
                "correct_answer": correct,
                "marks_obtained": marks,
                "maximum_marks": 1,
                "status": "Correct" if is_correct else "Incorrect",
                "explanation": question["explanation"],
            })

        return jsonify({
            "success": True,
            "results": results,
            "total_marks": total_marks,
            "maximum_total_marks": len(questions),
            "overall_feedback": (
                "Excellent! Keep it up."
                if total_marks >= len(questions) * 0.8
                else "Good attempt! Review the explanations and try again."
            ),
        })

    except Exception as exc:
        print("\nQuiz evaluation error:")
        print(repr(exc))
        return jsonify({
            "error": "Could not evaluate the quiz. Please try again."
        }), 500


if __name__ == "__main__":
    print("\n======================================")
    print("           StudyMate AI")
    print("======================================")
    print("Text model:", MODEL)
    print("Open: http://127.0.0.1:5000")
    print("Starting Flask server...\n")

    app.run(
        debug=True,
        host="127.0.0.1",
        port=5000,
    )