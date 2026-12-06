// Reusable quiz widget. Markup: .q[data-answer="a"] with [data-opt] buttons and .why.
document.querySelectorAll("[data-quiz]").forEach((quiz) => {
  const questions = [...quiz.querySelectorAll(".q")];
  const scoreEl = quiz.querySelector("[data-score]");
  const reset = quiz.querySelector("[data-reset]");
  let answered = 0;
  let correct = 0;

  const renderScore = () => {
    if (scoreEl) scoreEl.textContent = answered ? `${correct} / ${answered} correct` : "Not answered yet";
  };

  questions.forEach((q) => {
    const answer = q.dataset.answer;
    const buttons = [...q.querySelectorAll("[data-opt]")];
    const why = q.querySelector(".why");

    buttons.forEach((button) => {
      button.addEventListener("click", () => {
        if (q.dataset.done === "true") return;
        q.dataset.done = "true";
        answered += 1;
        const picked = button.dataset.opt;
        const right = picked === answer;
        if (right) {
          correct += 1;
          button.classList.add("correct");
        } else {
          button.classList.add("wrong");
          const target = buttons.find((b) => b.dataset.opt === answer);
          if (target) target.classList.add("correct");
        }
        buttons.forEach((b) => { b.disabled = true; });
        if (why) why.hidden = false;
        renderScore();
      });
    });
  });

  if (reset) {
    reset.addEventListener("click", () => {
      answered = 0;
      correct = 0;
      questions.forEach((q) => {
        delete q.dataset.done;
        q.querySelectorAll("[data-opt]").forEach((b) => {
          b.disabled = false;
          b.classList.remove("correct", "wrong");
        });
        const why = q.querySelector(".why");
        if (why) why.hidden = true;
      });
      renderScore();
    });
  }

  renderScore();
});
