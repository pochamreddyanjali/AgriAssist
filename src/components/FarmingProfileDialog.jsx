import {useEffect, useRef, useState} from "react";
import axios from "axios";
import {API_BASE_URL} from "../config/api";
import {notifyAuthenticationChanged} from "../context/notificationAuth";
import {profileForm, profilePatch} from "../utils/farmingProfile";

async function request(session, signal, method, data) {
  const current = () => !signal.aborted && localStorage.getItem("token") === session;
  try {
    const response = await axios({
      url: API_BASE_URL + "/auth/farming-profile",
      method, data, signal, timeout: 15000, withCredentials: false,
      headers: {Authorization: "Bearer " + session},
    });
    if (!current()) return;
    if (response.data?.success !== true || !response.data.farmingProfile) {
      throw Error("Unexpected farming profile response.");
    }
    return profileForm(response.data.farmingProfile);
  } catch (error) {
    if (!current()) return;
    if (error.response?.status === 401) {
      localStorage.removeItem("token");
      localStorage.removeItem("user");
      notifyAuthenticationChanged();
      return;
    }
    throw Error(error.response?.data?.message || "Could not reach the farming profile service. Try again.", {cause: error});
  }
}

export default function FarmingProfileDialog({session, states, close, onSaved}) {
  const [original, setOriginal] = useState(null);
  const [form, setForm] = useState(null);
  const [attempt, retry] = useState(0);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [pending, setPending] = useState(false);
  const dialog = useRef(null);
  const saving = useRef(null);

  useEffect(() => {
    const node = dialog.current;
    const opener = document.activeElement;
    node.showModal();
    return () => {
      saving.current?.abort();
      node.close();
      if (opener?.isConnected) opener.focus();
      else document.querySelector(".gs-tabs [aria-pressed=true]")?.focus();
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    request(session, controller.signal, "GET").then(value => {
      if (value && !controller.signal.aborted) {
        setOriginal(value);
        setForm(value);
      }
    }).catch(error => {
      if (!controller.signal.aborted) setError(error.message);
    });
    return () => controller.abort();
  }, [session, attempt]);

  const dirty = form && Object.keys(original).some(key => original[key] !== form[key]);
  function dismiss() {
    if (saving.current) return;
    if (!dirty || window.confirm("Discard unsaved farming profile changes?")) close();
  }
  const change = key => event => {
    const value = event.target.value;
    setForm(previous => ({...previous, [key]: value}));
    setError("");
    setSuccess("");
  };
  async function save(event) {
    event.preventDefault();
    if (saving.current || localStorage.getItem("token") !== session) return;
    setError("");
    setSuccess("");
    const controller = new AbortController();
    try {
      const patch = profilePatch(form, original);
      if (!Object.keys(patch).length) {
        setForm(original);
        return;
      }
      saving.current = controller;
      setPending(true);
      const confirmed = await request(session, controller.signal, "PATCH", patch);
      if (confirmed && !controller.signal.aborted && session === localStorage.getItem("token")) {
        setOriginal(confirmed);
        setForm(confirmed);
        setSuccess("Farming profile saved.");
        onSaved?.();
      }
    } catch (error) {
      if (!controller.signal.aborted) setError(error.message);
    } finally {
      saving.current = null;
      if (!controller.signal.aborted) setPending(false);
    }
  }

  return <dialog ref={dialog} aria-labelledby="farming-profile-title" onCancel={event => {
    event.preventDefault();
    dismiss();
  }}>
    <button type="button" disabled={pending} onClick={dismiss}>Close</button>
    <h2 id="farming-profile-title">Farming Profile</h2>
    <p>All fields are optional. Your answers are self-declared and will help identify potentially relevant government schemes. Official eligibility depends on each scheme’s requirements.</p>
    {error && <p role="alert">{error}</p>}
    {success && <p role="status">{success}</p>}
    {!form ? (error ? <button type="button" onClick={() => {setError(""); retry(n => n + 1);}}>Retry</button>
      : <p role="status">Loading farming profile...</p>) : <form onSubmit={save}>
      <fieldset className="gs-profile-fields gs-fields" disabled={pending}>
        <label>State or union territory where you farm
          <select value={form.stateId} onChange={change("stateId")}>
            <option value="">Prefer not to specify</option>
            {states.map(({id, label}) => <option key={id} value={id}>{label}</option>)}
          </select>
        </label>
        <label>Total agricultural landholding
          <input type="number" min="0" step="any" value={form.amount} onChange={change("amount")} aria-describedby="farming-area-help" />
        </label>
        <label>Land area unit
          <select value={form.unit} onChange={change("unit")} aria-describedby="farming-area-help">
            {["Hectare", "Acre", "Cent"].map(unit => <option key={unit}>{unit}</option>)}
          </select>
        </label>
        <label>Land ownership
          <select value={form.landOwnership} onChange={change("landOwnership")}>
            <option value="">Prefer not to specify</option>
            <option value="owner">I own agricultural land</option>
            <option value="tenant">I cultivate rented or leased land</option>
            <option value="both">Both</option>
          </select>
        </label>
      </fieldset>
      <p id="farming-area-help">Changing the unit changes how the entered amount is interpreted. Check the amount before saving. Clear the amount to remove it from your profile.</p>
      <button disabled={pending || !dirty}>{pending ? "Saving..." : "Save profile"}</button>
    </form>}
  </dialog>;
}
