export function profileForm(profile = {}) {
  return {
    stateId: profile.stateId ?? "",
    amount: String(profile.totalLandholdingHectares ?? ""),
    unit: "Hectare",
    landOwnership: profile.landOwnership ?? "",
  };
}

export function profilePatch(form, original) {
  const patch = {};
  for (const key of ["stateId", "landOwnership"]) {
    if (form[key] !== original[key]) patch[key] = form[key] || null;
  }
  if (form.amount !== original.amount || (form.amount && form.unit !== original.unit)) {
    const input = form.amount.trim();
    if (!input) {
      if (original.amount) patch.landholding = null;
    } else {
      const amount = Number(input);
      if (!/^(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(input) ||
          !Number.isFinite(amount) || (amount === 0 && /[1-9]/.test(input.split(/e/i)[0]))) {
        throw Error("Enter a finite, non-negative land area within the supported range.");
      }
      if (!["Hectare", "Acre", "Cent"].includes(form.unit)) throw Error("Choose a valid area unit.");
      patch.landholding = {amount, unit: form.unit};
    }
  }
  return patch;
}
