import React, { useState, useEffect, useCallback } from "react";
import { db } from "./firebase";
import {
  collection, addDoc, getDocs, doc, updateDoc, deleteDoc,
  query, orderBy, serverTimestamp,
} from "firebase/firestore";

// ─── Helpers ─────────────────────────────────────────────────────────────────
const uid = () => Math.random().toString(36).slice(2, 9).toUpperCase();
const todayStr = () => new Date().toISOString().slice(0, 10);
const genSWMSNumber = () => {
  const seq = String(Math.floor(Math.random() * 9000) + 1000);
  return `SWMS-${new Date().getFullYear()}-${seq}`;
};
const formatDate = (ts) => {
  if (!ts) return "—";
  const d = ts.toDate ? ts.toDate() : new Date(ts);
  return d.toLocaleDateString("en-AU", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
};

const RISK_LEVELS = ["Low", "Medium", "High", "Extreme"];
const RISK_COLORS = { Low: "#22c55e", Medium: "#f59e0b", High: "#ef4444", Extreme: "#7c3aed" };

const HAZARD_OPTIONS = [
  "Working at Height","Falling Objects","Crane / Rigging","Manual Handling",
  "Electrical Hazard","Struck by Equipment","Pinch Points","Unstable Ground",
  "Noise","Dust / Fumes","Hot Work / Welding","Chemical Exposure",
  "Slips / Trips / Falls","Traffic / Plant Interaction","UV Exposure",
  "Confined Space","Overhead Services","Weather / Wind","Fire Risk","Fatigue",
];
const PPE_OPTIONS = [
  "Hard Hat","Hi-Vis Vest","Safety Glasses","Welding Helmet","P2 Respirator",
  "Hearing Protection","Steel Cap Boots","Leather Gloves","Harness & Lanyard",
  "Face Shield","Sun Protection","Chemical Gloves","High-Cut Boots",
];
const WORK_TYPE_OPTIONS = [
  "Crane Lift","Steel Erection","Welding / Cutting","Concrete Pour",
  "Excavation","Demolition","Rigging","Scaffold Erection","Electrical Work",
  "Site Establishment","Traffic Management","Fabrication","Installation","Other",
];
const LEGISLATION_OPTIONS = [
  "OHS Act Victoria 2004","OHS Regulations Victoria 2017",
  "AS/NZS 5131 Constructional Steelwork","AS 4100 Steel Structures",
  "AS 1554 Structural Steel Welding","AS 2550 Cranes, Hoists & Winches",
  "AS 4991 Lifting Devices","COP: Manual Handling","COP: Noise",
  "COP: Working at Heights","COP: Plant","COP: Electrical Installations",
];
const STATUS_OPTIONS = ["Draft","Under Review","Approved","Archived"];
const STATUS_COLORS = { Draft:"#64748b", "Under Review":"#f59e0b", Approved:"#22c55e", Archived:"#475569" };

const emptyStep = () => ({
  id: uid(), sequence: "", hazards: [""], riskScore: "Medium",
  controls: [""], residualRisk: "Low", actionBy: "",
});
const freshForm = () => ({
  header: {
    swmsNumber: genSWMSNumber(), date: todayStr(), revision: "001",
    preparedBy: "", reviewedBy: "", supervisor: "", project: "",
    location: "", workType: "", scopeOfWork: "", status: "Draft",
  },
  ppe: [], legislation: [],
  steps: [emptyStep()],
  signOns: Array.from({ length: 6 }, () => ({ id: uid(), name: "", signature: "", date: todayStr() })),
});

// ─── Shared styles ────────────────────────────────────────────────────────────
const inputBase = {
  background:"#1e293b", border:"1px solid #334155", color:"#f1f5f9",
  borderRadius:6, padding:"7px 10px", fontSize:13, width:"100%",
  boxSizing:"border-box", outline:"none", fontFamily:"inherit",
};
const inputSm = { ...inputBase, fontSize:12, padding:"5px 8px" };
const btnAdd = {
  background:"transparent", border:"1px dashed #475569", color:"#94a3b8",
  borderRadius:4, padding:"3px 8px", fontSize:11, cursor:"pointer",
  alignSelf:"flex-start", fontFamily:"inherit",
};
const btnRem = {
  background:"#7f1d1d44", border:"1px solid #7f1d1d", color:"#fca5a5",
  borderRadius:4, padding:"3px 6px", fontSize:11, cursor:"pointer",
  flexShrink:0, fontFamily:"inherit",
};

// ─── Sub-components ───────────────────────────────────────────────────────────
function RiskBadge({ level }) {
  return (
    <span style={{ background:RISK_COLORS[level]||"#64748b", color:"#fff",
      fontWeight:700, fontSize:11, padding:"2px 8px", borderRadius:4,
      letterSpacing:"0.05em", display:"inline-block" }}>{level||"—"}</span>
  );
}

function StatusBadge({ status }) {
  return (
    <span style={{ background:(STATUS_COLORS[status]||"#64748b")+"33",
      border:`1px solid ${STATUS_COLORS[status]||"#64748b"}66`,
      color:STATUS_COLORS[status]||"#94a3b8",
      fontWeight:700, fontSize:11, padding:"2px 10px", borderRadius:10,
      letterSpacing:"0.05em", display:"inline-block" }}>{status||"Draft"}</span>
  );
}

function Toast({ msg, type }) {
  if (!msg) return null;
  const colors = { success:"#22c55e", error:"#ef4444", loading:"#f59e0b" };
  return (
    <div style={{ position:"fixed", bottom:24, right:24, zIndex:9999,
      background:"#1e293b", border:`1px solid ${colors[type]||"#334155"}`,
      borderLeft:`4px solid ${colors[type]||"#334155"}`,
      color:"#f1f5f9", borderRadius:8, padding:"12px 18px",
      fontSize:13, fontWeight:600, boxShadow:"0 4px 20px #00000055",
      display:"flex", alignItems:"center", gap:8 }}>
      {type==="loading" && <Spinner/>}
      {type==="success" && "✓ "}{type==="error" && "✕ "}{msg}
    </div>
  );
}

function Spinner() {
  return <span style={{ display:"inline-block", width:14, height:14,
    border:"2px solid #334155", borderTopColor:"#f59e0b",
    borderRadius:"50%", animation:"spin 0.7s linear infinite" }} />;
}

function TagInput({ items, onChange, placeholder }) {
  return (
    <div style={{ display:"flex", flexDirection:"column", gap:4 }}>
      {items.map((val,i) => (
        <div key={i} style={{ display:"flex", gap:4, alignItems:"center" }}>
          <input value={val}
            onChange={e => { const n=[...items]; n[i]=e.target.value; onChange(n); }}
            placeholder={`${placeholder} ${i+1}`} style={inputSm} />
          {items.length>1 && <button onClick={()=>onChange(items.filter((_,j)=>j!==i))} style={btnRem}>✕</button>}
        </div>
      ))}
      <button onClick={()=>onChange([...items,""])} style={btnAdd}>+ Add</button>
    </div>
  );
}

function HazardSelect({ items, onChange }) {
  return (
    <div style={{ display:"flex", flexDirection:"column", gap:4 }}>
      {items.map((val,i) => (
        <div key={i} style={{ display:"flex", gap:4, alignItems:"center" }}>
          <select value={val}
            onChange={e => { const n=[...items]; n[i]=e.target.value; onChange(n); }}
            style={inputSm}>
            <option value="">— Select Hazard —</option>
            {HAZARD_OPTIONS.map(h=><option key={h}>{h}</option>)}
          </select>
          {items.length>1 && <button onClick={()=>onChange(items.filter((_,j)=>j!==i))} style={btnRem}>✕</button>}
        </div>
      ))}
      <button onClick={()=>onChange([...items,""])} style={btnAdd}>+ Add Hazard</button>
    </div>
  );
}

function Field({ label, children, style }) {
  return (
    <div style={style}>
      <label style={{ display:"block", fontSize:10, fontWeight:700,
        letterSpacing:"0.08em", textTransform:"uppercase", color:"#64748b", marginBottom:5 }}>{label}</label>
      {children}
    </div>
  );
}

function Section({ title, icon, children }) {
  return (
    <div style={{ marginBottom:20, border:"1px solid #1e293b", borderRadius:10, overflow:"hidden" }}>
      <div style={{ background:"#1e293b", padding:"12px 18px",
        display:"flex", alignItems:"center", gap:8, borderBottom:"1px solid #334155" }}>
        <span style={{ fontSize:16 }}>{icon}</span>
        <span style={{ fontWeight:700, fontSize:13, letterSpacing:"0.04em", color:"#e2e8f0" }}>{title}</span>
      </div>
      <div style={{ padding:18 }}>{children}</div>
    </div>
  );
}

// ─── Step Card ────────────────────────────────────────────────────────────────
function StepCard({ step, idx, active, onToggle, onChange, onRemove, total }) {
  const riskColor = RISK_COLORS[step.riskScore]||"#64748b";
  return (
    <div style={{ border:`1px solid ${active?"#f59e0b":"#334155"}`,
      borderLeft:`4px solid ${riskColor}`, borderRadius:8,
      overflow:"hidden", background:"#0f172a", transition:"border-color 0.15s" }}>
      <div onClick={onToggle} style={{ display:"flex", alignItems:"center", gap:10,
        padding:"10px 14px", cursor:"pointer", background:active?"#1e293b":"transparent" }}>
        <span style={{ background:"#1e293b", border:`1px solid ${riskColor}44`, color:riskColor,
          borderRadius:4, width:26, height:26, display:"flex", alignItems:"center",
          justifyContent:"center", fontSize:11, fontWeight:700, flexShrink:0 }}>{idx+1}</span>
        <span style={{ flex:1, fontSize:13, color:step.sequence?"#f1f5f9":"#475569",
          fontWeight:step.sequence?500:400 }}>
          {step.sequence||"Untitled step — click to expand"}
        </span>
        <div style={{ display:"flex", alignItems:"center", gap:6 }}>
          <RiskBadge level={step.riskScore}/>
          {total>1 && <button onClick={e=>{e.stopPropagation();onRemove();}} style={{...btnRem,padding:"2px 6px"}}>✕</button>}
          <span style={{ color:"#475569", fontSize:12 }}>{active?"▲":"▼"}</span>
        </div>
      </div>
      {active && (
        <div style={{ padding:"14px 16px", borderTop:"1px solid #1e293b",
          display:"grid", gridTemplateColumns:"1fr 1fr", gap:14 }}>
          <div style={{ display:"flex", flexDirection:"column", gap:10 }}>
            <Field label="Work Step Description">
              <textarea value={step.sequence} onChange={e=>onChange({sequence:e.target.value})}
                rows={2} placeholder="Describe this work step..." style={{...inputBase,resize:"vertical"}}/>
            </Field>
            <Field label="Potential Hazards">
              <HazardSelect items={step.hazards} onChange={v=>onChange({hazards:v})}/>
            </Field>
            <Field label="Initial Risk Score">
              <select value={step.riskScore} onChange={e=>onChange({riskScore:e.target.value})} style={inputBase}>
                {RISK_LEVELS.map(l=><option key={l}>{l}</option>)}
              </select>
            </Field>
          </div>
          <div style={{ display:"flex", flexDirection:"column", gap:10 }}>
            <Field label="Control Measures">
              <TagInput items={step.controls} onChange={v=>onChange({controls:v})} placeholder="Control measure"/>
            </Field>
            <Field label="Residual Risk (after controls)">
              <select value={step.residualRisk} onChange={e=>onChange({residualRisk:e.target.value})} style={inputBase}>
                {RISK_LEVELS.map(l=><option key={l}>{l}</option>)}
              </select>
            </Field>
            <Field label="Action By">
              <input value={step.actionBy} onChange={e=>onChange({actionBy:e.target.value})}
                placeholder="Name / Role" style={inputBase}/>
            </Field>
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Records Dashboard ────────────────────────────────────────────────────────
function RecordsDashboard({ onNewSWMS, onLoadSWMS }) {
  const [records, setRecords] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [filterStatus, setFilterStatus] = useState("All");
  const [deleting, setDeleting] = useState(null);

  const loadRecords = useCallback(async () => {
    setLoading(true);
    try {
      const q = query(collection(db, "swms"), orderBy("savedAt", "desc"));
      const snap = await getDocs(q);
      setRecords(snap.docs.map(d => ({ id: d.id, ...d.data() })));
    } catch (e) {
      console.error(e);
    }
    setLoading(false);
  }, []);

  useEffect(() => { loadRecords(); }, [loadRecords]);

  const handleDelete = async (id) => {
    if (!window.confirm("Delete this SWMS record? This cannot be undone.")) return;
    setDeleting(id);
    await deleteDoc(doc(db, "swms", id));
    setRecords(r => r.filter(x => x.id !== id));
    setDeleting(null);
  };

  const filtered = records.filter(r => {
    const matchSearch = !search ||
      (r.header?.swmsNumber||"").toLowerCase().includes(search.toLowerCase()) ||
      (r.header?.project||"").toLowerCase().includes(search.toLowerCase()) ||
      (r.header?.location||"").toLowerCase().includes(search.toLowerCase()) ||
      (r.header?.workType||"").toLowerCase().includes(search.toLowerCase());
    const matchStatus = filterStatus==="All" || r.header?.status===filterStatus;
    return matchSearch && matchStatus;
  });

  const riskCount = (rec, lvl) => (rec.steps||[]).filter(s=>s.riskScore===lvl).length;

  return (
    <div>
      <div style={{ display:"flex", gap:10, marginBottom:20, flexWrap:"wrap", alignItems:"center" }}>
        <input value={search} onChange={e=>setSearch(e.target.value)}
          placeholder="🔍  Search by number, project, location..."
          style={{ ...inputBase, flex:1, minWidth:200 }}/>
        <select value={filterStatus} onChange={e=>setFilterStatus(e.target.value)} style={{...inputBase,width:"auto"}}>
          <option>All</option>
          {STATUS_OPTIONS.map(s=><option key={s}>{s}</option>)}
        </select>
        <button onClick={loadRecords} style={{ background:"#1e293b", border:"1px solid #334155",
          color:"#94a3b8", borderRadius:6, padding:"7px 14px", cursor:"pointer",
          fontSize:12, fontFamily:"inherit" }}>↻ Refresh</button>
        <button onClick={onNewSWMS} style={{ background:"#f59e0b", border:"none",
          color:"#0f172a", borderRadius:6, padding:"7px 16px", cursor:"pointer",
          fontSize:12, fontWeight:700, fontFamily:"inherit" }}>+ New SWMS</button>
      </div>

      {loading ? (
        <div style={{ textAlign:"center", padding:60, color:"#475569" }}>
          <Spinner/><span style={{ marginLeft:10 }}>Loading records…</span>
        </div>
      ) : filtered.length===0 ? (
        <div style={{ textAlign:"center", padding:60, color:"#475569",
          border:"2px dashed #1e293b", borderRadius:12 }}>
          <div style={{ fontSize:40, marginBottom:12 }}>📋</div>
          <div style={{ fontWeight:600, marginBottom:6 }}>
            {records.length===0 ? "No SWMS saved yet" : "No records match your search"}
          </div>
          <div style={{ fontSize:13 }}>
            {records.length===0 ? "Create your first SWMS to get started" : "Try a different search or filter"}
          </div>
          {records.length===0 && (
            <button onClick={onNewSWMS} style={{ marginTop:16, background:"#f59e0b",
              border:"none", color:"#0f172a", borderRadius:6, padding:"8px 20px",
              cursor:"pointer", fontSize:13, fontWeight:700, fontFamily:"inherit" }}>
              + Create First SWMS
            </button>
          )}
        </div>
      ) : (
        <div style={{ display:"flex", flexDirection:"column", gap:8 }}>
          <div style={{ fontSize:11, color:"#475569", marginBottom:4 }}>
            Showing {filtered.length} of {records.length} records
          </div>
          {filtered.map(rec => (
            <div key={rec.id} style={{ background:"#1e293b", border:"1px solid #334155",
              borderRadius:10, padding:"14px 16px", display:"flex",
              alignItems:"center", gap:14, flexWrap:"wrap", transition:"border-color 0.15s" }}
              onMouseEnter={e=>e.currentTarget.style.borderColor="#f59e0b55"}
              onMouseLeave={e=>e.currentTarget.style.borderColor="#334155"}>
              <div style={{ fontFamily:"'DM Mono',monospace", fontSize:13,
                color:"#f59e0b", fontWeight:700, minWidth:160 }}>
                {rec.header?.swmsNumber||"—"}
              </div>
              <div style={{ flex:1, minWidth:180 }}>
                <div style={{ fontWeight:600, fontSize:13, color:"#f1f5f9", marginBottom:3 }}>
                  {rec.header?.project||"Unnamed Project"}
                </div>
                <div style={{ fontSize:11, color:"#64748b" }}>
                  {[rec.header?.workType, rec.header?.location].filter(Boolean).join(" · ")||"No details"}
                </div>
              </div>
              <div style={{ display:"flex", gap:4, flexWrap:"wrap" }}>
                {RISK_LEVELS.filter(l=>riskCount(rec,l)>0).map(l=>(
                  <span key={l} style={{ background:RISK_COLORS[l]+"22",
                    border:`1px solid ${RISK_COLORS[l]}55`, color:RISK_COLORS[l],
                    borderRadius:10, padding:"2px 8px", fontSize:10, fontWeight:700 }}>
                    {l}: {riskCount(rec,l)}
                  </span>
                ))}
              </div>
              <StatusBadge status={rec.header?.status}/>
              <div style={{ fontSize:10, color:"#475569", textAlign:"right", minWidth:110 }}>
                {formatDate(rec.savedAt)}
              </div>
              <div style={{ display:"flex", gap:6 }}>
                <button onClick={()=>onLoadSWMS(rec)} style={{ background:"#0f172a",
                  border:"1px solid #334155", color:"#94a3b8", borderRadius:6,
                  padding:"5px 12px", cursor:"pointer", fontSize:11, fontFamily:"inherit", fontWeight:600 }}>
                  Open
                </button>
                <button onClick={()=>handleDelete(rec.id)} disabled={deleting===rec.id}
                  style={{ background:"#7f1d1d33", border:"1px solid #7f1d1d55",
                    color:"#fca5a5", borderRadius:6, padding:"5px 10px",
                    cursor:"pointer", fontSize:11, fontFamily:"inherit" }}>
                  {deleting===rec.id ? "…" : "✕"}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ─── Preview View ─────────────────────────────────────────────────────────────
function PreviewView({ header, ppe, legislation, steps, signOns }) {
  const th = { background:"#1e293b", padding:"8px 10px", fontSize:11, fontWeight:700,
    textTransform:"uppercase", letterSpacing:"0.08em", color:"#94a3b8",
    border:"1px solid #334155", textAlign:"left" };
  const td = { padding:"8px 10px", fontSize:12, color:"#e2e8f0",
    border:"1px solid #1e293b", verticalAlign:"top" };
  return (
    <div style={{ display:"flex", flexDirection:"column", gap:20 }}>
      <div style={{ border:"1px solid #f59e0b44", borderRadius:10, padding:20 }}>
        <div style={{ display:"flex", justifyContent:"space-between", alignItems:"flex-start", marginBottom:16 }}>
          <div>
            <div style={{ fontWeight:800, fontSize:22, letterSpacing:"0.04em" }}>SAFE WORK METHOD STATEMENT</div>
            <div style={{ color:"#94a3b8", fontSize:13, marginTop:2 }}>PENFAB STEEL — {header.workType||"General Works"}</div>
          </div>
          <div style={{ display:"flex", flexDirection:"column", alignItems:"flex-end", gap:6 }}>
            <div style={{ background:"#f59e0b", color:"#0f172a", fontFamily:"'DM Mono',monospace",
              fontWeight:700, fontSize:14, padding:"6px 16px", borderRadius:6 }}>{header.swmsNumber}</div>
            <StatusBadge status={header.status}/>
          </div>
        </div>
        <div style={{ display:"grid", gridTemplateColumns:"repeat(auto-fill,minmax(160px,1fr))", gap:8 }}>
          {[["Date",header.date],["Revision",header.revision],["Prepared By",header.preparedBy],
            ["Reviewed By",header.reviewedBy],["Supervisor",header.supervisor],
            ["Location",header.location],["Project",header.project],["Work Type",header.workType]].map(([k,v])=>(
            <div key={k} style={{ background:"#1e293b", borderRadius:6, padding:"8px 12px" }}>
              <div style={{ fontSize:10, color:"#64748b", fontWeight:700, marginBottom:2 }}>{k.toUpperCase()}</div>
              <div style={{ fontSize:13 }}>{v||"—"}</div>
            </div>
          ))}
        </div>
        {header.scopeOfWork && (
          <div style={{ marginTop:10, background:"#1e293b", borderRadius:6, padding:"10px 12px" }}>
            <div style={{ fontSize:10, color:"#64748b", fontWeight:700, marginBottom:4 }}>SCOPE OF WORK</div>
            <div style={{ fontSize:13 }}>{header.scopeOfWork}</div>
          </div>
        )}
      </div>

      {ppe.length>0 && (
        <PreviewSection title="PPE & Equipment">
          <div style={{ display:"flex", flexWrap:"wrap", gap:6 }}>
            {ppe.map(p=><span key={p} style={{ background:"#f59e0b22", border:"1px solid #f59e0b55",
              color:"#fde68a", borderRadius:20, padding:"3px 12px", fontSize:12, fontWeight:600 }}>✓ {p}</span>)}
          </div>
        </PreviewSection>
      )}

      {legislation.length>0 && (
        <PreviewSection title="Legislation & Codes of Practice">
          <div style={{ display:"flex", flexWrap:"wrap", gap:6 }}>
            {legislation.map(l=><span key={l} style={{ background:"#3b82f622", border:"1px solid #3b82f655",
              color:"#93c5fd", borderRadius:20, padding:"3px 12px", fontSize:12 }}>{l}</span>)}
          </div>
        </PreviewSection>
      )}

      <PreviewSection title="Work Sequence & Risk Controls">
        <div style={{ overflowX:"auto" }}>
          <table style={{ width:"100%", borderCollapse:"collapse", minWidth:700 }}>
            <thead>
              <tr>{["#","Work Step","Hazards","Risk","Control Measures","Residual","Action By"].map(h=>(
                <th key={h} style={th}>{h}</th>
              ))}</tr>
            </thead>
            <tbody>
              {steps.map((s,i)=>(
                <tr key={s.id} style={{ background:i%2===0?"#0f172a":"#111827" }}>
                  <td style={{...td,color:"#64748b",fontWeight:700,textAlign:"center"}}>{i+1}</td>
                  <td style={td}>{s.sequence||"—"}</td>
                  <td style={td}>{s.hazards.filter(Boolean).map((h,j)=>(
                    <div key={j} style={{ marginBottom:2, color:"#fca5a5", fontSize:11 }}>• {h}</div>
                  ))}</td>
                  <td style={td}><RiskBadge level={s.riskScore}/></td>
                  <td style={td}>{s.controls.filter(Boolean).map((c,j)=>(
                    <div key={j} style={{ marginBottom:3, fontSize:11 }}>
                      <span style={{ color:"#22c55e", marginRight:4 }}>✓</span>{c}
                    </div>
                  ))}</td>
                  <td style={td}><RiskBadge level={s.residualRisk}/></td>
                  <td style={{...td,color:"#94a3b8"}}>{s.actionBy||"—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </PreviewSection>

      <PreviewSection title="SWMS Sign On">
        <table style={{ width:"100%", borderCollapse:"collapse" }}>
          <thead><tr>{["Name","Signature","Date"].map(h=><th key={h} style={th}>{h}</th>)}</tr></thead>
          <tbody>{signOns.map((s,i)=>(
            <tr key={s.id} style={{ background:i%2===0?"#0f172a":"#111827" }}>
              <td style={td}>{s.name||<span style={{color:"#334155"}}>—</span>}</td>
              <td style={{...td,fontStyle:"italic",color:"#94a3b8"}}>{s.signature||""}</td>
              <td style={{...td,fontFamily:"'DM Mono',monospace",fontSize:11}}>{s.date}</td>
            </tr>
          ))}</tbody>
        </table>
      </PreviewSection>
    </div>
  );
}

function PreviewSection({ title, children }) {
  return (
    <div style={{ border:"1px solid #334155", borderRadius:10, overflow:"hidden" }}>
      <div style={{ background:"#1e293b", padding:"10px 16px", fontSize:12,
        fontWeight:700, letterSpacing:"0.07em", textTransform:"uppercase",
        color:"#94a3b8", borderBottom:"1px solid #334155" }}>{title}</div>
      <div style={{ padding:16 }}>{children}</div>
    </div>
  );
}

// ─── Main App ─────────────────────────────────────────────────────────────────
export default function SWMSApp() {
  const [page, setPage] = useState("records");
  const [view, setView] = useState("form");
  const [toast, setToast] = useState({ msg:"", type:"success" });
  const [cloudId, setCloudId] = useState(null);
  const [form, setForm] = useState(freshForm());

  const { header, ppe, legislation, steps, signOns } = form;
  const setHeader = patch => setForm(f => ({ ...f, header:{ ...f.header, ...patch } }));
  const setPpe    = v => setForm(f => ({ ...f, ppe: v }));
  const setLegislation = v => setForm(f => ({ ...f, legislation: v }));
  const setSteps  = v => setForm(f => ({ ...f, steps: typeof v==="function" ? v(f.steps) : v }));
  const setSignOns= v => setForm(f => ({ ...f, signOns: typeof v==="function" ? v(f.signOns) : v }));
  const [activeStep, setActiveStep] = useState(null);

  const showToast = (msg, type="success", duration=3000) => {
    setToast({ msg, type });
    if (duration) setTimeout(() => setToast({ msg:"", type }), duration);
  };

  const handleCloudSave = async () => {
    showToast("Saving to cloud…", "loading", 0);
    const payload = { header, ppe, legislation, steps, signOns, savedAt: serverTimestamp() };
    try {
      if (cloudId) {
        await updateDoc(doc(db, "swms", cloudId), payload);
        showToast(`${header.swmsNumber} updated ✓`);
      } else {
        const ref = await addDoc(collection(db, "swms"), payload);
        setCloudId(ref.id);
        showToast(`${header.swmsNumber} saved to cloud ✓`);
      }
    } catch (e) {
      showToast("Save failed — check Firebase config", "error");
      console.error(e);
    }
  };

  const handleLoadSWMS = (rec) => {
    setForm({
      header:   rec.header   || freshForm().header,
      ppe:      rec.ppe      || [],
      legislation: rec.legislation || [],
      steps:    rec.steps    || [emptyStep()],
      signOns:  rec.signOns  || freshForm().signOns,
    });
    setCloudId(rec.id);
    setActiveStep(null);
    setView("form");
    setPage("form");
  };

  const handleNewSWMS = () => {
    setForm(freshForm());
    setCloudId(null);
    setActiveStep(null);
    setView("form");
    setPage("form");
  };

  const updateStep = (id, patch) =>
    setSteps(s => s.map(st => st.id===id ? { ...st, ...patch } : st));
  const addStep = () => {
    const s = emptyStep();
    setSteps(prev => [...prev, s]);
    setActiveStep(s.id);
  };
  const removeStep = id => { setSteps(s => s.filter(st => st.id!==id)); setActiveStep(null); };
  const riskCount = lvl => steps.filter(s => s.riskScore===lvl).length;

  return (
    <div style={{ minHeight:"100vh", background:"#0f172a", color:"#f1f5f9",
      fontFamily:"'DM Sans','Segoe UI',sans-serif", paddingBottom:80 }}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;700&family=DM+Mono:wght@500&display=swap');
        * { box-sizing:border-box; }
        input::placeholder,textarea::placeholder { color:#475569; }
        select option { background:#1e293b; }
        ::-webkit-scrollbar { width:6px; }
        ::-webkit-scrollbar-track { background:#1e293b; }
        ::-webkit-scrollbar-thumb { background:#334155; border-radius:3px; }
        @keyframes spin { to { transform:rotate(360deg); } }
      `}</style>

      <Toast {...toast}/>

      {/* NAV BAR */}
      <div style={{ background:"#0f172a", borderBottom:"3px solid #f59e0b",
        padding:"0 24px", display:"flex", alignItems:"center",
        justifyContent:"space-between", position:"sticky", top:0, zIndex:100, height:60 }}>
        <div style={{ display:"flex", alignItems:"center", gap:12 }}>
          <div style={{ width:36, height:36, background:"#f59e0b", borderRadius:8,
            display:"flex", alignItems:"center", justifyContent:"center",
            fontWeight:700, fontSize:18, color:"#0f172a" }}>⚠</div>
          <div>
            <div style={{ fontWeight:700, fontSize:15, letterSpacing:"0.02em" }}>PENFAB STEEL</div>
            <div style={{ fontSize:11, color:"#94a3b8", marginTop:-2 }}>Safe Work Method Statement</div>
          </div>
        </div>
        <div style={{ display:"flex", alignItems:"center", gap:8, flexWrap:"wrap" }}>
          {[["records","📁 Records"],["form","✏ SWMS Editor"]].map(([p,label])=>(
            <button key={p} onClick={()=>setPage(p)} style={{
              background:page===p?"#1e293b":"transparent",
              color:page===p?"#f1f5f9":"#64748b",
              border:page===p?"1px solid #334155":"1px solid transparent",
              borderRadius:6, padding:"6px 14px", fontWeight:600,
              fontSize:12, cursor:"pointer", fontFamily:"inherit" }}>{label}</button>
          ))}
          {page==="form" && (
            <>
              <div style={{ width:1, height:24, background:"#334155" }}/>
              <div style={{ fontFamily:"'DM Mono',monospace", fontSize:11,
                color:"#f59e0b", background:"#1e293b", border:"1px solid #334155",
                borderRadius:6, padding:"4px 10px" }}>{header.swmsNumber}</div>
              {["form","preview"].map(v=>(
                <button key={v} onClick={()=>setView(v)} style={{
                  background:view===v?"#f59e0b":"transparent",
                  color:view===v?"#0f172a":"#94a3b8",
                  border:view===v?"none":"1px solid #334155",
                  borderRadius:6, padding:"6px 12px", fontWeight:600,
                  fontSize:12, cursor:"pointer", fontFamily:"inherit" }}>
                  {v==="form"?"Edit":"Preview"}
                </button>
              ))}
              <button onClick={handleCloudSave} style={{ background:"#22c55e", color:"#fff",
                border:"none", borderRadius:6, padding:"6px 14px",
                fontWeight:700, fontSize:12, cursor:"pointer", fontFamily:"inherit" }}>
                ☁ Save to Cloud
              </button>
            </>
          )}
        </div>
      </div>

      <div style={{ maxWidth:1100, margin:"0 auto", padding:"24px 16px" }}>

        {page==="records" && (
          <RecordsDashboard onNewSWMS={handleNewSWMS} onLoadSWMS={handleLoadSWMS}/>
        )}

        {page==="form" && (
          <>
            {/* Cloud status bar */}
            <div style={{ background:"#1e293b", border:"1px solid #334155",
              borderRadius:8, padding:"10px 16px", marginBottom:20,
              display:"flex", alignItems:"center", justifyContent:"space-between",
              fontSize:12, gap:10, flexWrap:"wrap" }}>
              <div style={{ display:"flex", alignItems:"center", gap:10 }}>
                <span style={{ color:cloudId?"#22c55e":"#f59e0b", fontWeight:700 }}>
                  {cloudId ? "☁ Synced to cloud" : "○ Not yet saved to cloud"}
                </span>
                {cloudId && <span style={{ color:"#475569" }}>ID: {cloudId.slice(0,12)}…</span>}
              </div>
              <div style={{ display:"flex", gap:6, alignItems:"center" }}>
                {RISK_LEVELS.map(lvl=>(
                  <span key={lvl} style={{ background:RISK_COLORS[lvl]+"22",
                    border:`1px solid ${RISK_COLORS[lvl]}55`, borderRadius:20,
                    padding:"2px 10px", fontSize:11, color:RISK_COLORS[lvl], fontWeight:700 }}>
                    {lvl}: {riskCount(lvl)}
                  </span>
                ))}
                <span style={{ color:"#475569", marginLeft:4 }}>{steps.length} steps</span>
              </div>
            </div>

            {view==="form" ? (
              <>
                {/* 01 Document Details */}
                <Section title="01 — Document Details" icon="📋">
                  <div style={{ display:"grid", gridTemplateColumns:"repeat(auto-fill,minmax(200px,1fr))", gap:12 }}>
                    <Field label="SWMS Number">
                      <div style={{ display:"flex", gap:6 }}>
                        <input value={header.swmsNumber} onChange={e=>setHeader({swmsNumber:e.target.value})} style={{...inputBase,flex:1}}/>
                        <button onClick={()=>setHeader({swmsNumber:genSWMSNumber()})}
                          style={{ background:"#1e293b", border:"1px solid #334155", color:"#f59e0b",
                            borderRadius:6, padding:"0 10px", cursor:"pointer", fontSize:14, fontFamily:"inherit" }}>↻</button>
                      </div>
                    </Field>
                    <Field label="Date"><input type="date" value={header.date} onChange={e=>setHeader({date:e.target.value})} style={inputBase}/></Field>
                    <Field label="Revision"><input value={header.revision} onChange={e=>setHeader({revision:e.target.value})} style={inputBase} placeholder="001"/></Field>
                    <Field label="Status">
                      <select value={header.status||"Draft"} onChange={e=>setHeader({status:e.target.value})} style={inputBase}>
                        {STATUS_OPTIONS.map(s=><option key={s}>{s}</option>)}
                      </select>
                    </Field>
                    <Field label="Prepared By"><input value={header.preparedBy} onChange={e=>setHeader({preparedBy:e.target.value})} style={inputBase} placeholder="Full name"/></Field>
                    <Field label="Reviewed By"><input value={header.reviewedBy} onChange={e=>setHeader({reviewedBy:e.target.value})} style={inputBase} placeholder="Full name"/></Field>
                    <Field label="Responsible Supervisor"><input value={header.supervisor} onChange={e=>setHeader({supervisor:e.target.value})} style={inputBase} placeholder="Full name"/></Field>
                    <Field label="Project Name"><input value={header.project} onChange={e=>setHeader({project:e.target.value})} style={inputBase} placeholder="Project name"/></Field>
                    <Field label="Job Location"><input value={header.location} onChange={e=>setHeader({location:e.target.value})} style={inputBase} placeholder="Site address"/></Field>
                    <Field label="Work Type">
                      <select value={header.workType} onChange={e=>setHeader({workType:e.target.value})} style={inputBase}>
                        <option value="">— Select —</option>
                        {WORK_TYPE_OPTIONS.map(w=><option key={w}>{w}</option>)}
                      </select>
                    </Field>
                  </div>
                  <Field label="Scope of Work" style={{marginTop:12}}>
                    <textarea value={header.scopeOfWork} onChange={e=>setHeader({scopeOfWork:e.target.value})}
                      rows={3} placeholder="Describe the scope of work..." style={{...inputBase,resize:"vertical"}}/>
                  </Field>
                </Section>

                {/* 02 PPE */}
                <Section title="02 — PPE & Equipment Required" icon="🦺">
                  <div style={{ display:"grid", gridTemplateColumns:"repeat(auto-fill,minmax(175px,1fr))", gap:8 }}>
                    {PPE_OPTIONS.map(item=>(
                      <label key={item} style={{ display:"flex", alignItems:"center", gap:8,
                        background:ppe.includes(item)?"#f59e0b22":"#1e293b",
                        border:`1px solid ${ppe.includes(item)?"#f59e0b66":"#334155"}`,
                        borderRadius:6, padding:"8px 12px", cursor:"pointer",
                        fontSize:12, fontWeight:ppe.includes(item)?600:400,
                        color:ppe.includes(item)?"#fde68a":"#94a3b8", transition:"all 0.15s" }}>
                        <input type="checkbox" checked={ppe.includes(item)}
                          onChange={e=>setPpe(p=>e.target.checked?[...p,item]:p.filter(x=>x!==item))}
                          style={{ accentColor:"#f59e0b", width:14, height:14 }}/>
                        {item}
                      </label>
                    ))}
                  </div>
                </Section>

                {/* 03 Legislation */}
                <Section title="03 — Legislation & Codes of Practice" icon="📖">
                  <div style={{ display:"grid", gridTemplateColumns:"repeat(auto-fill,minmax(240px,1fr))", gap:8 }}>
                    {LEGISLATION_OPTIONS.map(item=>(
                      <label key={item} style={{ display:"flex", alignItems:"center", gap:8,
                        background:legislation.includes(item)?"#3b82f622":"#1e293b",
                        border:`1px solid ${legislation.includes(item)?"#3b82f666":"#334155"}`,
                        borderRadius:6, padding:"8px 12px", cursor:"pointer",
                        fontSize:12, fontWeight:legislation.includes(item)?600:400,
                        color:legislation.includes(item)?"#93c5fd":"#94a3b8", transition:"all 0.15s" }}>
                        <input type="checkbox" checked={legislation.includes(item)}
                          onChange={e=>setLegislation(l=>e.target.checked?[...l,item]:l.filter(x=>x!==item))}
                          style={{ accentColor:"#3b82f6", width:14, height:14 }}/>
                        {item}
                      </label>
                    ))}
                  </div>
                </Section>

                {/* 04 Work Steps */}
                <Section title="04 — Work Sequence & Risk Controls" icon="⚙">
                  <div style={{ display:"flex", flexDirection:"column", gap:10 }}>
                    {steps.map((step,idx)=>(
                      <StepCard key={step.id} step={step} idx={idx}
                        active={activeStep===step.id}
                        onToggle={()=>setActiveStep(activeStep===step.id?null:step.id)}
                        onChange={patch=>updateStep(step.id,patch)}
                        onRemove={()=>removeStep(step.id)}
                        total={steps.length}/>
                    ))}
                    <button onClick={addStep} style={{ background:"transparent",
                      border:"2px dashed #334155", color:"#64748b", borderRadius:8,
                      padding:14, fontSize:13, fontWeight:600, cursor:"pointer",
                      fontFamily:"inherit", display:"flex", alignItems:"center",
                      justifyContent:"center", gap:8 }}
                      onMouseEnter={e=>{e.currentTarget.style.borderColor="#f59e0b";e.currentTarget.style.color="#f59e0b"}}
                      onMouseLeave={e=>{e.currentTarget.style.borderColor="#334155";e.currentTarget.style.color="#64748b"}}>
                      + Add Work Step
                    </button>
                  </div>
                </Section>

                {/* 05 Sign On */}
                <Section title="05 — SWMS Sign On" icon="✍">
                  <div style={{ display:"grid", gridTemplateColumns:"repeat(auto-fill,minmax(280px,1fr))", gap:10 }}>
                    {signOns.map((s,i)=>(
                      <div key={s.id} style={{ background:"#1e293b", border:"1px solid #334155",
                        borderRadius:8, padding:12, display:"flex", flexDirection:"column", gap:6 }}>
                        <div style={{ fontSize:10, color:"#64748b", fontWeight:600, marginBottom:2 }}>PERSON {i+1}</div>
                        <input value={s.name}
                          onChange={e=>setSignOns(so=>so.map((x,j)=>j===i?{...x,name:e.target.value}:x))}
                          placeholder="Full name" style={inputSm}/>
                        <input value={s.signature||""}
                          onChange={e=>setSignOns(so=>so.map((x,j)=>j===i?{...x,signature:e.target.value}:x))}
                          placeholder="Signature (type name)" style={{...inputSm,fontStyle:"italic"}}/>
                        <input type="date" value={s.date}
                          onChange={e=>setSignOns(so=>so.map((x,j)=>j===i?{...x,date:e.target.value}:x))}
                          style={inputSm}/>
                      </div>
                    ))}
                  </div>
                  <button onClick={()=>setSignOns(s=>[...s,{id:uid(),name:"",signature:"",date:todayStr()}])}
                    style={{...btnAdd,marginTop:10,fontSize:12,padding:"6px 14px"}}>+ Add Person</button>
                </Section>

                <div style={{ display:"flex", gap:10, justifyContent:"flex-end", marginTop:8 }}>
                  <button onClick={()=>setPage("records")} style={{ background:"transparent",
                    border:"1px solid #334155", color:"#94a3b8", borderRadius:8,
                    padding:"10px 20px", fontSize:13, cursor:"pointer", fontFamily:"inherit" }}>
                    ← Back to Records
                  </button>
                  <button onClick={handleCloudSave} style={{ background:"#22c55e",
                    border:"none", color:"#fff", borderRadius:8, padding:"10px 28px",
                    fontSize:14, fontWeight:700, cursor:"pointer", fontFamily:"inherit" }}>
                    ☁ Save to Cloud
                  </button>
                </div>
              </>
            ) : (
              <PreviewView header={header} ppe={ppe} legislation={legislation} steps={steps} signOns={signOns}/>
            )}
          </>
        )}
      </div>
    </div>
  );
}
