// ============================================================
// StudyMate AI - Complete JavaScript
// ============================================================

let currentExamId = null;
let currentQuizId = null;
let currentChatId = null;
let selectedFile = null;
let recognition = null;
let thinkHarder = false;

const HISTORY_KEY = "studymate_history_v3";

// ============================================================
// STARTUP
// ============================================================

document.addEventListener("DOMContentLoaded", () => {
    setupNormalInput();
    setupFileInputs();
    setupMicrophone();
    loadHistory();

    const savedCurrent = localStorage.getItem("studymate_current_chat");
    const history = getHistory();
    const savedChat = history.find(chat => chat.id === savedCurrent);

    if (savedChat) {
        currentChatId = savedChat.id;
        renderChat(savedChat);
        renderHistoryList();
    } else {
        startNewChat(false);
    }
});

// ============================================================
// NORMAL CHAT
// ============================================================

async function sendMessage() {
    const input = document.getElementById("user-input");
    const sendButton = document.getElementById("send-button");

    if (!input) return;

    const message = input.value.trim();

    if (!message && !selectedFile) return;

    const fileForMessage = selectedFile;
    const historyBefore = getCurrentChatMessages();

    addMessage(
        message || "Please explain this uploaded file.",
        "user-message",
        fileForMessage
    );

    input.value = "";
    clearSelectedFile();
    closeComposerMenu();

    if (sendButton) {
        sendButton.disabled = true;
        sendButton.textContent = "Sending...";
    }

    const loading = addMessage("Generating answer...", "bot-message loading");

    const formData = new FormData();
    formData.append("message", message);
    formData.append("history", JSON.stringify(historyBefore));
    formData.append("think_harder", String(thinkHarder));

    if (fileForMessage) {
        formData.append("file", fileForMessage);
    }

    try {
        const response = await fetch("/chat", {
            method: "POST",
            body: formData
        });

        const data = await response.json();

        if (!response.ok) {
            throw new Error(data.reply || "Server error: " + response.status);
        }

        if (loading) loading.remove();
        addMessage(
            data.reply || "Sorry, I could not generate a response.",
            "bot-message"
        );

    } catch (error) {
        console.error("Chat error:", error);

        if (loading) loading.remove();

        addMessage(
            "Could not connect to the server.\n\nPlease check the VS Code terminal for the exact error.",
            "bot-message error-message"
        );

    } finally {
        if (sendButton) {
            sendButton.disabled = false;
            sendButton.textContent = "Send";
        }
    }
}

// ============================================================
// QUICK MODES
// ============================================================

function selectMode(mode) {
    const sections = [
        document.getElementById("exam-section"),
        document.getElementById("quiz-section")
    ];

    sections.forEach(section => {
        if (section) section.style.display = "none";
    });

    if (mode === "exam") {
        const section = document.getElementById("exam-section");

        if (!section) return;

        section.style.display = "block";
        focusAndScroll("exam-topic", section);
        return;
    }

    if (mode === "quiz") {
        const section = document.getElementById("quiz-section");

        if (!section) return;

        section.style.display = "block";
        focusAndScroll("quiz-topic", section);
        return;
    }

    const input = document.getElementById("user-input");

    if (!input) return;

    if (mode === "explain") {
        input.value = "Explain this topic in simple words: ";
    } else if (mode === "summarize") {
        input.value = "Summarize this topic: ";
    } else if (mode === "example") {
        input.value = "Give me a simple real-world example of this topic: ";
    }

    input.focus();
    scrollToComposer();
}

function focusAndScroll(inputId, section) {
    const input = document.getElementById(inputId);

    setTimeout(() => {
        scrollToElement(section);

        if (input) {
            input.focus({ preventScroll: true });
        }
    }, 80);
}

// ============================================================
// CHAT MESSAGE UI
// ============================================================

function addMessage(message, className, file = null) {
    message = cleanTextFormatting(message);

    const chatBox = document.getElementById("chat-box");

    if (!chatBox) return null;

    const messageDiv = document.createElement("div");

    messageDiv.className = className;
    messageDiv.style.whiteSpace = "pre-wrap";

    if (file && file.type && file.type.startsWith("image/")) {

        const image = document.createElement("img");

        image.className = "message-image";
        image.alt = "Uploaded study image";
        image.src = URL.createObjectURL(file);

        messageDiv.appendChild(image);

        if (message) {
            const text = document.createElement("div");

            text.textContent = message;

            messageDiv.appendChild(text);
        }

    } else if (file) {

        const fileLabel = document.createElement("div");

        fileLabel.className = "message-file";
        fileLabel.textContent = "📎 " + file.name;

        messageDiv.appendChild(fileLabel);

        if (message) {
            const text = document.createElement("div");

            text.textContent = message;

            messageDiv.appendChild(text);
        }

    } else {

        messageDiv.textContent = message;
    }

    chatBox.appendChild(messageDiv);

    scrollToElement(messageDiv, 110);

    const isUser = className.includes("user-message");
    const isLoading = className.includes("loading");

    if (!isLoading && (isUser || className.includes("bot-message"))) {
        saveChatMessage(
            isUser ? "user" : "bot",
            message
        );
    }

    return messageDiv;
}

// ============================================================
// PHOTOS + FILES
// ============================================================

function setupFileInputs() {
    const imageInput = document.getElementById("image-input");
    const fileInput = document.getElementById("file-input");

    if (imageInput) {

        imageInput.addEventListener("change", () => {

            if (imageInput.files && imageInput.files[0]) {
                setSelectedFile(imageInput.files[0]);
            }

            imageInput.value = "";
        });
    }

    if (fileInput) {

        fileInput.addEventListener("change", () => {

            if (fileInput.files && fileInput.files[0]) {
                setSelectedFile(fileInput.files[0]);
            }

            fileInput.value = "";
        });
    }
}

function openImagePicker() {
    const input = document.getElementById("image-input");

    closeComposerMenu();

    if (input) {
        input.click();
    }
}

function openFilePicker() {
    const input = document.getElementById("file-input");

    closeComposerMenu();

    if (input) {
        input.click();
    }
}

function setSelectedFile(file) {
    if (!file) return;

    const allowedImage = file.type.startsWith("image/");

    const allowedFile = [
        "application/pdf",
        "text/plain",
        "text/markdown",
        "text/csv",
        "application/json",
        "text/html",
        "text/css",
        "text/javascript",
        "application/javascript"
    ].includes(file.type)
    ||
    /\.(py|java|c|cpp|h|html|css|js|sql|md|txt|csv|json|pdf)$/i.test(file.name);

    if (!allowedImage && !allowedFile) {
        alert("Please choose an image or a supported study file.");
        return;
    }

    selectedFile = file;

    const preview = document.getElementById("image-preview");
    const previewImage = document.getElementById("preview-image");
    const previewName = document.getElementById("preview-name");

    if (preview) {
        preview.style.display = "flex";
    }

    if (previewName) {
        previewName.textContent = file.name;
    }

    if (previewImage) {

        if (file.type.startsWith("image/")) {

            previewImage.src = URL.createObjectURL(file);
            previewImage.style.display = "block";

        } else {

            previewImage.removeAttribute("src");
            previewImage.style.display = "none";
        }
    }

    scrollToComposer();
}

function clearSelectedFile() {
    selectedFile = null;

    const preview = document.getElementById("image-preview");
    const previewImage = document.getElementById("preview-image");
    const previewName = document.getElementById("preview-name");

    if (preview) {
        preview.style.display = "none";
    }

    if (previewImage) {
        previewImage.removeAttribute("src");
    }

    if (previewName) {
        previewName.textContent = "";
    }
}

// Backward-compatible name used by older UI code.
function clearSelectedImage() {
    clearSelectedFile();
}

// ============================================================
// + MENU / PLUGINS / THINK HARDER
// ============================================================

function toggleComposerMenu() {
    const menu = document.getElementById("composer-menu");

    if (menu) {
        menu.classList.toggle("show");
    }
}

function closeComposerMenu() {
    const menu = document.getElementById("composer-menu");

    if (menu) {
        menu.classList.remove("show");
    }
}

document.addEventListener("click", event => {

    const wrapper = document.querySelector(".composer-wrapper");
    const menu = document.getElementById("composer-menu");

    if (
        wrapper &&
        menu &&
        !wrapper.contains(event.target)
    ) {
        menu.classList.remove("show");
    }
});

function openPlugins() {
    closeComposerMenu();

    const modal = document.getElementById("plugin-modal");

    if (modal) {
        modal.classList.add("show");
    }
}

function closePlugins(event) {

    if (event && event.target !== event.currentTarget) {
        return;
    }

    const modal = document.getElementById("plugin-modal");

    if (modal) {
        modal.classList.remove("show");
    }
}

function usePlugin(mode) {
    closePlugins();
    selectMode(mode);
}

function toggleThinkHarder() {

    thinkHarder = !thinkHarder;

    const button = document.getElementById("think-harder-menu-button");
    const status = document.getElementById("think-status");

    if (button) {
        button.textContent = thinkHarder
            ? "🧠 Think harder ✓"
            : "🧠 Think harder";
    }

    if (status) {
        status.textContent = thinkHarder
            ? "Think harder is ON"
            : "";
    }

    closeComposerMenu();
}

// ============================================================
// MICROPHONE
// ============================================================

function setupMicrophone() {

    const SpeechRecognition =
        window.SpeechRecognition ||
        window.webkitSpeechRecognition;

    if (!SpeechRecognition) return;

    recognition = new SpeechRecognition();

    recognition.lang = "en-IN";
    recognition.continuous = false;
    recognition.interimResults = false;

    recognition.onresult = event => {

        const transcript =
            event.results[0][0].transcript;

        const input =
            document.getElementById("user-input");

        if (input) {
            input.value = transcript;
            input.focus();
        }
    };

    recognition.onerror = event => {
        console.error(
            "Microphone error:",
            event.error
        );
    };
}

function startMicrophone() {

    closeComposerMenu();

    if (!recognition) {
        alert(
            "Voice input is not supported by this browser. Try Google Chrome."
        );
        return;
    }

    try {
        recognition.start();
    } catch (error) {
        console.log("Microphone is already active.");
    }
}

// ============================================================
// EXAM - 10 QUESTIONS
// ============================================================

async function generateExamQuestions() {

    const topicInput =
        document.getElementById("exam-topic");

    const container =
        document.getElementById("exam-questions");

    const submitButton =
        document.getElementById("submit-exam-button");

    const moreButton =
        document.getElementById("more-exam-button");

    const result =
        document.getElementById("exam-result");

    if (!topicInput || !container) return;

    const topic = topicInput.value.trim();

    if (!topic) {
        alert("Please enter an exam topic.");
        topicInput.focus();
        return;
    }

    currentExamId = null;

    container.innerHTML =
        loadingHTML("Generating 10 exam questions...");

    if (result) {
        result.innerHTML = "";
    }

    if (submitButton) {
        submitButton.style.display = "none";
    }

    if (moreButton) {
        moreButton.style.display = "none";
    }

    scrollToElement(container);

    try {

        const response = await fetch(
            "/exam/generate",
            {
                method: "POST",
                headers: {
                    "Content-Type": "application/json"
                },
                body: JSON.stringify({
                    topic: topic
                })
            }
        );

        const data = await response.json();

        if (!response.ok) {
            throw new Error(
                data.error ||
                "Could not generate exam questions."
            );
        }

        currentExamId = data.exam_id;

        container.innerHTML = "";

        appendExamQuestions(data.questions);

        if (submitButton) {
            submitButton.style.display = "inline-flex";
        }

        if (moreButton) {
            moreButton.style.display = "inline-flex";
        }

        scrollToElement(container);

    } catch (error) {

        console.error(
            "Exam generation error:",
            error
        );

        container.innerHTML =
            errorHTML(error.message);

        scrollToElement(container);
    }
}

function appendExamQuestions(questions) {

    const container =
        document.getElementById("exam-questions");

    if (!container) return;

    questions.forEach(question => {

        const card =
            document.createElement("div");

        card.className =
            "question-card exam-question-card";

        card.dataset.questionId =
            question.id;

        card.innerHTML = `
            <div class="question-header">
                <span>Question ${escapeHtml(question.id)}</span>
                <span>${escapeHtml(question.marks)} Marks</span>
            </div>

            <div class="question-text">
                ${escapeHtml(question.question)}
            </div>

            <textarea
                class="exam-answer"
                data-question-id="${escapeAttribute(question.id)}"
                placeholder="Write your answer here..."
            ></textarea>
        `;

        container.appendChild(card);
    });
}

async function generateMoreExamQuestions() {

    if (!currentExamId) {
        alert(
            "Please generate the first 10 exam questions first."
        );
        return;
    }

    const container =
        document.getElementById("exam-questions");

    const submitButton =
        document.getElementById("submit-exam-button");

    const moreButton =
        document.getElementById("more-exam-button");

    const result =
        document.getElementById("exam-result");

    if (!container) return;

    if (moreButton) {
        moreButton.disabled = true;
        moreButton.textContent = "Generating...";
    }

    container.innerHTML =
        loadingHTML(
            "Generating another 10 questions on the same topic..."
        );

    if (submitButton) {
        submitButton.style.display = "none";
    }

    if (result) {
        result.innerHTML = "";
    }

    scrollToElement(container);

    try {

        const response = await fetch(
            "/exam/more",
            {
                method: "POST",
                headers: {
                    "Content-Type": "application/json"
                },
                body: JSON.stringify({
                    exam_id: currentExamId
                })
            }
        );

        const data = await response.json();

        if (!response.ok) {
            throw new Error(
                data.error ||
                "Could not generate more exam questions."
            );
        }

        currentExamId = data.exam_id;

        container.innerHTML = "";

        appendExamQuestions(data.questions);

        if (submitButton) {
            submitButton.style.display = "inline-flex";
        }

        scrollToElement(container);

    } catch (error) {

        console.error(
            "More exam questions error:",
            error
        );

        container.innerHTML =
            errorHTML(error.message);

    } finally {

        if (moreButton) {

            moreButton.disabled = false;
            moreButton.textContent = "➕ More Questions";
            moreButton.style.display = "inline-flex";
        }
    }
}

async function submitExam() {

    if (!currentExamId) {
        alert("Please generate the exam first.");
        return;
    }

    const answerBoxes =
        document.querySelectorAll(
            "#exam-questions .exam-answer"
        );

    const submitButton =
        document.getElementById("submit-exam-button");

    const result =
        document.getElementById("exam-result");

    const moreButton =
        document.getElementById("more-exam-button");

    if (!answerBoxes.length) {
        alert(
            "Please generate the exam questions first."
        );
        return;
    }

    const answers =
        Array.from(answerBoxes).map(box => ({
            question_id: box.dataset.questionId,
            answer: box.value.trim()
        }));

    if (
        answers.some(
            item => !item.answer
        )
    ) {
        alert(
            `Please answer all ${answers.length} questions before submitting.`
        );
        return;
    }

    submitButton.disabled = true;
    submitButton.textContent = "Evaluating...";

    if (result) {
        result.innerHTML =
            loadingHTML(
                "Evaluating your answers..."
            );
    }

    scrollToElement(
        result || submitButton
    );

    try {

        const response = await fetch(
            "/exam/evaluate",
            {
                method: "POST",
                headers: {
                    "Content-Type": "application/json"
                },
                body: JSON.stringify({
                    exam_id: currentExamId,
                    answers: answers
                })
            }
        );

        const data = await response.json();

        if (!response.ok) {
            throw new Error(
                data.error ||
                "Could not evaluate the exam."
            );
        }

        renderExamResult(data);

        submitButton.textContent =
            "Exam Submitted";

        if (moreButton) {
            moreButton.disabled = false;
        }

        scrollToElement(result);

    } catch (error) {

        console.error(
            "Exam evaluation error:",
            error
        );

        if (result) {
            result.innerHTML =
                errorHTML(error.message);
        }

        submitButton.disabled = false;
        submitButton.textContent =
            "Submit All Answers";
    }
}

function renderExamResult(data) {

    const container =
        document.getElementById("exam-result");

    if (!container) return;

    container.innerHTML = `
        <div class="score-card">
            <h2>🎉 Exam Result</h2>

            <div class="score">
                ${escapeHtml(data.total_marks)}
                /
                ${escapeHtml(data.maximum_total_marks)}
            </div>

            <p>
                ${escapeHtml(data.overall_feedback || "")}
            </p>
        </div>
    `;

    data.results.forEach(result => {

        const card =
            document.createElement("div");

        card.className =
            "answer-result-card";

        card.innerHTML = `
            <h3>
                Question ${escapeHtml(result.question_number)}
            </h3>

            <p>
                <strong>Status:</strong>
                ${escapeHtml(result.status)}
            </p>

            <p>
                <strong>Marks:</strong>
                ${escapeHtml(result.marks_obtained)}
                /
                ${escapeHtml(result.maximum_marks)}
            </p>

            <p>
                <strong>Your Answer:</strong>
            </p>

            <div class="answer-box">
                ${escapeHtml(result.student_answer)}
            </div>

            <p>
                <strong>Correct Answer:</strong>
            </p>

            <div class="answer-box">
                ${escapeHtml(result.correct_answer)}
            </div>

            <p>
                <strong>Explanation:</strong>
            </p>

            <div class="answer-box">
                ${escapeHtml(result.explanation)}
            </div>
        `;

        container.appendChild(card);
    });
}

// ============================================================
// QUIZ - 10 QUESTIONS
// ============================================================

async function generateQuizQuestions() {

    const topicInput =
        document.getElementById("quiz-topic");

    const container =
        document.getElementById("quiz-questions");

    const submitButton =
        document.getElementById("submit-quiz-button");

    const moreButton =
        document.getElementById("more-quiz-button");

    const result =
        document.getElementById("quiz-result");

    if (!topicInput || !container) return;

    const topic =
        topicInput.value.trim();

    if (!topic) {
        alert("Please enter a quiz topic.");
        topicInput.focus();
        return;
    }

    currentQuizId = null;

    container.innerHTML =
        loadingHTML(
            "Generating 10 quiz questions..."
        );

    if (result) {
        result.innerHTML = "";
    }

    if (submitButton) {
        submitButton.style.display = "none";
    }

    if (moreButton) {
        moreButton.style.display = "none";
    }

    scrollToElement(container);

    try {

        const response = await fetch(
            "/quiz/generate",
            {
                method: "POST",
                headers: {
                    "Content-Type": "application/json"
                },
                body: JSON.stringify({
                    topic: topic
                })
            }
        );

        const data =
            await response.json();

        if (!response.ok) {
            throw new Error(
                data.error ||
                "Could not generate quiz questions."
            );
        }

        currentQuizId =
            data.quiz_id;

        container.innerHTML = "";

        appendQuizQuestions(
            data.questions
        );

        if (submitButton) {
            submitButton.style.display =
                "inline-flex";
        }

        if (moreButton) {
            moreButton.style.display =
                "inline-flex";
        }

        scrollToElement(container);

    } catch (error) {

        console.error(
            "Quiz generation error:",
            error
        );

        container.innerHTML =
            errorHTML(error.message);

        scrollToElement(container);
    }
}

function appendQuizQuestions(questions) {

    const container =
        document.getElementById(
            "quiz-questions"
        );

    if (!container) return;

    questions.forEach(question => {

        const card =
            document.createElement("div");

        card.className =
            "question-card quiz-question-card";

        card.dataset.questionId =
            question.id;

        let optionsHTML = "";

        question.options.forEach(
            (option, optionIndex) => {

                const optionId =
                    `quiz_${question.id}_${optionIndex}`;

                optionsHTML += `
                    <label
                        class="quiz-option"
                        for="${optionId}"
                    >
                        <input
                            type="radio"
                            id="${optionId}"
                            name="quiz-${escapeAttribute(question.id)}"
                            value="${escapeAttribute(option)}"
                        >

                        <span>
                            ${escapeHtml(option)}
                        </span>
                    </label>
                `;
            }
        );

        card.innerHTML = `
            <div class="question-header">
                <span>
                    Question ${escapeHtml(question.id)}
                </span>

                <span>
                    1 Mark
                </span>
            </div>

            <div class="question-text">
                ${escapeHtml(question.question)}
            </div>

            <div class="quiz-options">
                ${optionsHTML}
            </div>
        `;

        container.appendChild(card);
    });
}

async function generateMoreQuizQuestions() {

    if (!currentQuizId) {

        alert(
            "Please generate the first 10 quiz questions first."
        );

        return;
    }

    const container =
        document.getElementById(
            "quiz-questions"
        );

    const submitButton =
        document.getElementById(
            "submit-quiz-button"
        );

    const moreButton =
        document.getElementById(
            "more-quiz-button"
        );

    const result =
        document.getElementById(
            "quiz-result"
        );

    if (!container) return;

    if (moreButton) {
        moreButton.disabled = true;
        moreButton.textContent =
            "Generating...";
    }

    container.innerHTML =
        loadingHTML(
            "Generating another 10 questions on the same topic..."
        );

    if (submitButton) {
        submitButton.style.display =
            "none";
    }

    if (result) {
        result.innerHTML = "";
    }

    scrollToElement(container);

    try {

        const response =
            await fetch(
                "/quiz/more",
                {
                    method: "POST",
                    headers: {
                        "Content-Type":
                            "application/json"
                    },
                    body: JSON.stringify({
                        quiz_id:
                            currentQuizId
                    })
                }
            );

        const data =
            await response.json();

        if (!response.ok) {
            throw new Error(
                data.error ||
                "Could not generate more quiz questions."
            );
        }

        currentQuizId =
            data.quiz_id;

        container.innerHTML = "";

        appendQuizQuestions(
            data.questions
        );

        if (submitButton) {
            submitButton.style.display =
                "inline-flex";
        }

        scrollToElement(container);

    } catch (error) {

        console.error(
            "More quiz questions error:",
            error
        );

        container.innerHTML =
            errorHTML(error.message);

    } finally {

        if (moreButton) {

            moreButton.disabled = false;

            moreButton.textContent =
                "➕ More Questions";

            moreButton.style.display =
                "inline-flex";
        }
    }
}

async function submitQuiz() {

    if (!currentQuizId) {

        alert(
            "Please generate the quiz first."
        );

        return;
    }

    const cards =
        document.querySelectorAll(
            "#quiz-questions .quiz-question-card"
        );

    const submitButton =
        document.getElementById(
            "submit-quiz-button"
        );

    const result =
        document.getElementById(
            "quiz-result"
        );

    const moreButton =
        document.getElementById(
            "more-quiz-button"
        );

    if (!cards.length) {

        alert(
            "Please generate the quiz questions first."
        );

        return;
    }

    const answers = [];

    cards.forEach(card => {

        const selected =
            card.querySelector(
                "input[type='radio']:checked"
            );

        answers.push({
            question_id:
                card.dataset.questionId,

            answer:
                selected
                    ? selected.value
                    : ""
        });
    });

    if (
        answers.some(
            item => !item.answer
        )
    ) {

        alert(
            `Please answer all ${answers.length} quiz questions.`
        );

        return;
    }

    submitButton.disabled = true;

    submitButton.textContent =
        "Checking...";

    if (result) {
        result.innerHTML =
            loadingHTML(
                "Checking your answers..."
            );
    }

    scrollToElement(
        result || submitButton
    );

    try {

        const response =
            await fetch(
                "/quiz/evaluate",
                {
                    method: "POST",
                    headers: {
                        "Content-Type":
                            "application/json"
                    },
                    body: JSON.stringify({
                        quiz_id:
                            currentQuizId,

                        answers:
                            answers
                    })
                }
            );

        const data =
            await response.json();

        if (!response.ok) {
            throw new Error(
                data.error ||
                "Could not evaluate the quiz."
            );
        }

        renderQuizResult(data);

        submitButton.textContent =
            "Quiz Submitted";

        if (moreButton) {
            moreButton.disabled = false;
        }

        scrollToElement(result);

    } catch (error) {

        console.error(
            "Quiz evaluation error:",
            error
        );

        if (result) {
            result.innerHTML =
                errorHTML(error.message);
        }

        submitButton.disabled = false;

        submitButton.textContent =
            "Submit Quiz";
    }
}

function renderQuizResult(data) {

    const container =
        document.getElementById(
            "quiz-result"
        );

    if (!container) return;

    container.innerHTML = `
        <div class="score-card">
            <h2>🎉 Quiz Result</h2>

            <div class="score">
                ${escapeHtml(data.total_marks)}
                /
                ${escapeHtml(data.maximum_total_marks)}
            </div>

            <p>
                ${escapeHtml(
                    data.overall_feedback || ""
                )}
            </p>
        </div>
    `;

    data.results.forEach(result => {

        const card =
            document.createElement("div");

        card.className =
            "answer-result-card";

        card.innerHTML = `
            <h3>
                Question
                ${escapeHtml(
                    result.question_number
                )}
            </h3>

            <p>
                <strong>Status:</strong>
                ${escapeHtml(
                    result.status
                )}
            </p>

            <p>
                <strong>Marks:</strong>
                ${escapeHtml(
                    result.marks_obtained
                )}
                /
                ${escapeHtml(
                    result.maximum_marks
                )}
            </p>

            <p>
                <strong>Your Answer:</strong>
            </p>

            <div class="answer-box">
                ${escapeHtml(
                    result.student_answer
                )}
            </div>

            <p>
                <strong>Correct Answer:</strong>
            </p>

            <div class="answer-box">
                ${escapeHtml(
                    result.correct_answer
                )}
            </div>

            <p>
                <strong>Explanation:</strong>
            </p>

            <div class="answer-box">
                ${escapeHtml(
                    result.explanation
                )}
            </div>
        `;

        container.appendChild(card);
    });
}

// ============================================================
// EDUCATIONAL IMAGE GENERATION
// ============================================================

// ============================================================
// HISTORY
// ============================================================

function getHistory() {

    try {

        return (
            JSON.parse(
                localStorage.getItem(
                    HISTORY_KEY
                )
            ) || []
        );

    } catch (error) {

        return [];
    }
}

function saveHistoryList(history) {

    localStorage.setItem(
        HISTORY_KEY,
        JSON.stringify(history)
    );
}

function getCurrentChatMessages() {

    if (!currentChatId) return [];

    const chat =
        getHistory().find(
            item => item.id === currentChatId
        );

    return chat
        ? chat.messages.slice(-8)
        : [];
}

function startNewChat(shouldScroll = true) {

    currentExamId = null;
    currentQuizId = null;

    clearSelectedFile();
    closeComposerMenu();
    closePlugins();

    // Hide and clear all mode content so a new chat starts completely fresh.
    [
        "exam-section",
        "quiz-section"
    ].forEach(id => {

        const section =
            document.getElementById(id);

        if (section) {
            section.style.display =
                "none";
        }
    });

    const resetElements = [
        ["exam-topic", ""],
        ["quiz-topic", ""],
        ["exam-questions", ""],
        ["quiz-questions", ""],
        ["exam-result", ""],
        ["quiz-result", ""]
    ];

    resetElements.forEach(
        ([id, value]) => {

            const element =
                document.getElementById(id);

            if (element) {

                element.value !== undefined
                    ? element.value = value
                    : element.innerHTML = value;
            }
        }
    );

    const examSubmit =
        document.getElementById(
            "submit-exam-button"
        );

    const examMore =
        document.getElementById(
            "more-exam-button"
        );

    const quizSubmit =
        document.getElementById(
            "submit-quiz-button"
        );

    const quizMore =
        document.getElementById(
            "more-quiz-button"
        );

    if (examSubmit) {

        examSubmit.style.display =
            "none";

        examSubmit.disabled = false;

        examSubmit.textContent =
            "Submit All Answers";
    }

    if (examMore) {

        examMore.style.display =
            "none";

        examMore.disabled = false;
    }

    if (quizSubmit) {

        quizSubmit.style.display =
            "none";

        quizSubmit.disabled = false;

        quizSubmit.textContent =
            "Submit Quiz";
    }

    if (quizMore) {

        quizMore.style.display =
            "none";

        quizMore.disabled = false;
    }

    const input =
        document.getElementById(
            "user-input"
        );

    if (input) {
        input.value = "";
    }

    currentChatId =
        "chat_" +
        Date.now() +
        "_" +
        Math.random()
            .toString(36)
            .slice(2);

    localStorage.setItem(
        "studymate_current_chat",
        currentChatId
    );

    const history =
        getHistory();

    history.unshift({
        id: currentChatId,
        title: "New Chat",
        messages: [],
        updatedAt:
            new Date().toISOString()
    });

    saveHistoryList(
        history.slice(0, 50)
    );

    renderHistoryList();
    renderWelcome();

    if (shouldScroll) {

        window.scrollTo({
            top: 0,
            behavior: "smooth"
        });
    }
}

function renderWelcome() {

    const chatBox =
        document.getElementById(
            "chat-box"
        );

    if (!chatBox) return;

    chatBox.innerHTML = `
        <div class="bot-message welcome-message">
            <strong>Hello! 👋 I'm StudyMate AI.</strong><br><br>
            Ask me anything about your studies!
        </div>
    `;
}

function saveChatMessage(role, text) {

    if (!currentChatId || !text) {
        return;
    }

    const history =
        getHistory();

    const chat =
        history.find(
            item => item.id === currentChatId
        );

    if (!chat) return;

    chat.messages.push({
        role: role,
        text: String(text),
        time:
            new Date().toISOString()
    });

    if (
        chat.title === "New Chat" &&
        role === "user"
    ) {

        chat.title =
            String(text)
                .replace(/\s+/g, " ")
                .slice(0, 50)
            ||
            "New Chat";
    }

    chat.updatedAt =
        new Date().toISOString();

    history.sort(
        (a, b) =>
            new Date(
                b.updatedAt || 0
            ) -
            new Date(
                a.updatedAt || 0
            )
    );

    saveHistoryList(
        history.slice(0, 50)
    );

    renderHistoryList();
}

function loadHistory() {
    renderHistoryList();
}

function renderHistoryList() {

    const list =
        document.getElementById(
            "history-list"
        );

    if (!list) return;

    const history =
        getHistory();

    list.innerHTML = "";

    if (!history.length) {

        list.innerHTML =
            `<div class="empty-history">No chats yet.</div>`;

        return;
    }

    history.forEach(chat => {

        const button =
            document.createElement(
                "button"
            );

        button.className =
            "history-item" +
            (
                chat.id === currentChatId
                    ? " active"
                    : ""
            );

        button.textContent =
            chat.title || "New Chat";

        button.title =
            chat.title || "New Chat";

        button.addEventListener(
            "click",
            () =>
                openHistoryChat(
                    chat.id
                )
        );

        list.appendChild(button);
    });
}

function renderChat(chat) {

    const chatBox =
        document.getElementById(
            "chat-box"
        );

    if (!chatBox) return;

    chatBox.innerHTML = "";

    if (
        !chat.messages ||
        !chat.messages.length
    ) {

        renderWelcome();
        return;
    }

    chat.messages.forEach(message => {

        const div =
            document.createElement(
                "div"
            );

        div.className =
            message.role === "user"
                ? "user-message"
                : "bot-message";

        div.style.whiteSpace =
            "pre-wrap";

        div.textContent =
            cleanTextFormatting(
                message.text
            );

        chatBox.appendChild(div);
    });
}

function openHistoryChat(chatId) {

    const chat =
        getHistory().find(
            item => item.id === chatId
        );

    if (!chat) return;

    currentChatId = chatId;

    localStorage.setItem(
        "studymate_current_chat",
        currentChatId
    );

    renderChat(chat);
    renderHistoryList();

    closeHistory();

    scrollToElement(
        document.getElementById(
            "chat-box"
        ),
        70
    );
}

function openHistory() {

    const sidebar =
        document.getElementById(
            "history-sidebar"
        );

    const overlay =
        document.getElementById(
            "history-overlay"
        );

    if (sidebar) {
        sidebar.classList.add(
            "open"
        );
    }

    if (overlay) {
        overlay.classList.add(
            "show"
        );
    }
}

function closeHistory() {

    const sidebar =
        document.getElementById(
            "history-sidebar"
        );

    const overlay =
        document.getElementById(
            "history-overlay"
        );

    if (sidebar) {
        sidebar.classList.remove(
            "open"
        );
    }

    if (overlay) {
        overlay.classList.remove(
            "show"
        );
    }
}

// ============================================================
// SCROLLING - RELIABLE WITH FIXED COMPOSER
// ============================================================

function scrollToComposer() {

    const composer =
        document.getElementById(
            "composer"
        );

    if (!composer) return;

    setTimeout(() => {

        composer.scrollIntoView({
            behavior: "smooth",
            block: "end"
        });

    }, 50);
}

function scrollToElement(element) {

    if (!element) return;

    setTimeout(() => {

        element.scrollIntoView({
            behavior: "smooth",
            block: "start"
        });

    }, 80);
}

// ============================================================
// ENTER KEYS
// ============================================================

function setupNormalInput() {

    const input =
        document.getElementById(
            "user-input"
        );

    if (!input) return;

    input.addEventListener(
        "keydown",
        event => {

            if (
                event.key === "Enter" &&
                !event.shiftKey
            ) {

                event.preventDefault();

                sendMessage();
            }
        }
    );
}

document.addEventListener(
    "keydown",
    event => {

        if (event.key !== "Enter") return;

        const active =
            document.activeElement;

        if (
            active &&
            active.id === "exam-topic"
        ) {

            event.preventDefault();

            generateExamQuestions();

        } else if (
            active &&
            active.id === "quiz-topic"
        ) {

            event.preventDefault();

            generateQuizQuestions();
        }
    }
);

// ============================================================
// HELPERS
// ============================================================

function cleanTextFormatting(value) {

    if (
        value === null ||
        value === undefined
    ) {
        return "";
    }

    return String(value)
        .replace(
            /^\s*#{1,6}\s*/gm,
            ""
        )
        .replace(
            /\*\*(.*?)\*\*/gs,
            "$1"
        )
        .replace(
            /__(.*?)__/gs,
            "$1"
        )
        .trim();
}

function loadingHTML(text) {

    return `
        <div class="bot-message loading">
            <span class="loading-dot">●</span>
            ${escapeHtml(text)}
        </div>
    `;
}

function errorHTML(text) {

    return `
        <div class="bot-message error-message">
            ${escapeHtml(text)}
        </div>
    `;
}

function escapeHtml(value) {

    if (
        value === null ||
        value === undefined
    ) {
        return "";
    }

    return String(value)
        .replace(
            /&/g,
            "&amp;"
        )
        .replace(
            /</g,
            "&lt;"
        )
        .replace(
            />/g,
            "&gt;"
        )
        .replace(
            /"/g,
            "&quot;"
        )
        .replace(
            /'/g,
            "&#039;"
        );
}

function escapeAttribute(value) {
    return escapeHtml(value);
}