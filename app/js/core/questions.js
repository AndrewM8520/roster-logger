// Asking about anything that's in doubt. An answer only counts if it's one of the choices.
export const CHECKED = [{ value: 'checked', label: 'I’ve checked it against the roster' }];

export function asker(answers) {
  const questions = [];
  const ask = question => {
    const answer = question.options.some(o => o.value === answers[question.id]) ? answers[question.id] : null;
    questions.push({ ...question, answer });
    return answer;
  };
  return { questions, ask };
}

// Codes that aren't put in the calendar, with the dates they're on
export function leftOutOf(days) {
  const found = new Map();
  for (const day of days) {
    if (day.kind === 'none' && day.code) found.set(day.code, [...(found.get(day.code) ?? []), day.date]);
  }
  return [...found].map(([code, dates]) => ({ code, dates }));
}
