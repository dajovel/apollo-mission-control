import { useState, useEffect, useRef, useCallback } from "react";

// ── API layer ─────────────────────────────────────────────────
// All data comes from the real FastAPI backend.
// Base URL is empty so Vite proxy forwards /api/* to localhost:8000

const api = {
  get:    (path)       => fetch(path).then(r => r.json()),
  post:   (path, body) => fetch(path, { method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify(body) }).then(r => r.json()),
  delete: (path)       => fetch(path, { method:"DELETE" }).then(r => r.json()),
};

// ── Theme ─────────────────────────────────────────────────────
const RP = {
  dark:  { base:"#191724",surface:"#1f1d2e",overlay:"#26233a",muted:"#6e6a86",subtle:"#908caa",text:"#e0def4",love:"#eb6f92",gold:"#f6c177",rose:"#ebbcba",pine:"#31748f",foam:"#9ccfd8",iris:"#c4a7e7",hlLow:"#21202e",hlMed:"#403d52",hlHigh:"#524f67",warn:"#f6c177",danger:"#eb6f92" },
  light: { base:"#faf4ed",surface:"#fffaf3",overlay:"#f2e9e1",muted:"#9893a5",subtle:"#797593",text:"#575279",love:"#b4637a",gold:"#ea9d34",rose:"#d7827a",pine:"#286983",foam:"#56949f",iris:"#907aa9",hlLow:"#f4ede8",hlMed:"#dfdad9",hlHigh:"#cecacd",warn:"#ea9d34",danger:"#b4637a" },
};
const HUE_KEY = { rose:"love",pine:"pine",foam:"foam",gold:"gold",iris:"iris" };
const HUES    = ["rose","pine","foam","gold","iris"];
const PIPE_STEPS = ["Sync","Apollo","Confirm","Execute","Test","Review","Skill","Done"];
const STEP_FOR_STATUS = { pending:1,confirmed:2,running:3,blocked:3,testing:4,review:5,skill_update:6,complete:7,stopped:3,failed:3 };
const FIX_OPTIONS = [
  { id:"skill",  label:"Update skill file",  desc:"Permanent — won't ask again" },
  { id:"ticket", label:"Update Jira ticket", desc:"Fix at source"               },
  { id:"claude", label:"Update CLAUDE.md",   desc:"Fix orchestration context"   },
  { id:"inline", label:"Answer inline only", desc:"One-off unblock"             },
];
const TICKET_TYPES = ["bug","improvement","feature","security","hardware","documentation"];
const TEAMS        = ["Software","Hardware","Security","Infrastructure","Documentation"];

function useTheme() {
  const [dark, setDark] = useState(() => {
    const saved = localStorage.getItem("apollo-theme");
    return saved !== null ? saved === "dark" : true;
  });

  const toggle = (val) => {
    const next = typeof val === "boolean" ? val : !dark;
    setDark(next);
    localStorage.setItem("apollo-theme", next ? "dark" : "light");
  };

  const t  = dark ? RP.dark : RP.light;
  const ac = (hue) => t[HUE_KEY[hue]||hue] || t.iris;
  return { t, dark, setDark: toggle, ac };
}

// ── Shared UI ─────────────────────────────────────────────────
function Tag({ children, color, bg, border, style={} }) {
  return <span style={{ fontSize:8,padding:"1px 6px",borderRadius:3,fontFamily:"monospace",color,background:bg||color+"15",border:`1px solid ${border||color+"33"}`,...style }}>{children}</span>;
}
function Btn({ children, onClick, variant="outline", color, disabled, style={} }) {
  const base = { fontSize:10,padding:"5px 14px",borderRadius:4,cursor:disabled?"default":"pointer",fontFamily:"monospace",letterSpacing:"0.08em",transition:"all 0.18s",border:"none",opacity:disabled?0.4:1 };
  if(variant==="filled") return <button onClick={onClick} disabled={disabled} style={{ ...base,background:color,color:"#191724",fontWeight:700,...style }}>{children}</button>;
  return <button onClick={onClick} disabled={disabled} style={{ ...base,background:"transparent",border:`1px solid ${color}`,color,...style }}>{children}</button>;
}
function Field({ label, value, onChange, placeholder, t, ac, multiline=false }) {
  const s = { width:"100%",padding:"7px 10px",background:t.base,border:`1px solid ${t.hlMed}`,borderRadius:4,color:t.text,fontSize:10,fontFamily:"monospace",outline:"none",resize:multiline?"vertical":"none" };
  return (
    <div style={{ marginBottom:10 }}>
      <div style={{ fontSize:8,color:t.muted,letterSpacing:"0.12em",marginBottom:5 }}>{label}</div>
      {multiline
        ? <textarea value={value} onChange={e=>onChange(e.target.value)} placeholder={placeholder} rows={3} style={s} onFocus={e=>e.target.style.borderColor=ac} onBlur={e=>e.target.style.borderColor=t.hlMed}/>
        : <input value={value} onChange={e=>onChange(e.target.value)} placeholder={placeholder} style={s} onFocus={e=>e.target.style.borderColor=ac} onBlur={e=>e.target.style.borderColor=t.hlMed}/>
      }
    </div>
  );
}
function Sel({ label, value, onChange, options, t, ac }) {
  return (
    <div style={{ marginBottom:10 }}>
      <div style={{ fontSize:8,color:t.muted,letterSpacing:"0.12em",marginBottom:5 }}>{label}</div>
      <select value={value} onChange={e=>onChange(e.target.value)} style={{ width:"100%",padding:"7px 10px",background:t.base,border:`1px solid ${t.hlMed}`,borderRadius:4,color:t.text,fontSize:10,fontFamily:"monospace",outline:"none" }} onFocus={e=>e.target.style.borderColor=ac} onBlur={e=>e.target.style.borderColor=t.hlMed}>
        {options.map(o=><option key={o} value={o}>{o}</option>)}
      </select>
    </div>
  );
}

// ── Mini Pipeline ─────────────────────────────────────────────
function MiniPipeline({ status, ac, t }) {
  const active  = STEP_FOR_STATUS[status] ?? 1;
  const blocked = status === "blocked";
  const stopped = status === "stopped" || status === "failed";
  return (
    <div style={{ display:"flex",alignItems:"center" }}>
      {PIPE_STEPS.map((step,i) => {
        const done=i<active, cur=i===active;
        const col = blocked&&cur ? t.warn : stopped&&cur ? t.danger : ac;
        return (
          <div key={step} style={{ display:"flex",alignItems:"center",flex:1 }}>
            <div style={{ display:"flex",flexDirection:"column",alignItems:"center",flex:1 }}>
              <div style={{ width:16,height:16,borderRadius:"50%",flexShrink:0,background:done?ac:cur?t.overlay:t.hlLow,border:`1.5px solid ${done||cur?col:t.hlMed}`,display:"flex",alignItems:"center",justifyContent:"center",fontSize:7,fontWeight:700,color:done?t.base:cur?col:t.muted,boxShadow:cur?`0 0 8px ${col}55`:"none",transition:"all 0.4s" }}>
                {stopped&&cur ? "✕" : blocked&&cur ? "!" : done ? "✓" : i+1}
              </div>
              <span style={{ fontSize:6,marginTop:3,letterSpacing:"0.06em",whiteSpace:"nowrap",color:done||cur?col:t.hlMed,transition:"color 0.4s" }}>{step.toUpperCase()}</span>
            </div>
            {i<PIPE_STEPS.length-1 && <div style={{ height:1,flex:0.3,marginBottom:14,background:done?ac+"77":t.hlLow,transition:"background 0.4s" }}/>}
          </div>
        );
      })}
    </div>
  );
}

// ── Blocker Thread ────────────────────────────────────────────
function BlockerThread({ thread, onRespond, ac, t }) {
  const [resp,setResp] = useState("");
  const [fix,setFix]   = useState("inline");
  const isPending = thread.length > 0 && !thread[thread.length-1].response;
  const handle = () => { if(!resp.trim()) return; onRespond(resp,fix); setResp(""); setFix("inline"); };
  return (
    <div style={{ marginTop:10 }}>
      <div style={{ fontSize:8,color:t.muted,letterSpacing:"0.14em",marginBottom:8 }}>BLOCKER THREAD</div>
      {thread.map((entry,i) => (
        <div key={i} style={{ marginBottom:10 }}>
          <div style={{ background:t.warn+"0A",border:`1px solid ${t.warn}33`,borderLeft:`3px solid ${t.warn}`,borderRadius:4,padding:"8px 10px",marginBottom:6 }}>
            <div style={{ fontSize:8,color:t.warn,letterSpacing:"0.1em",marginBottom:4 }}>AGENT · {entry.attempted_action||entry.attemptedAction}</div>
            <div style={{ fontSize:10,color:t.subtle,lineHeight:1.6 }}>{entry.question}</div>
          </div>
          {entry.response && (
            <div style={{ background:ac+"0A",border:`1px solid ${ac}33`,borderLeft:`3px solid ${ac}`,borderRadius:4,padding:"8px 10px",marginLeft:12 }}>
              <div style={{ fontSize:8,color:ac,letterSpacing:"0.1em",marginBottom:4 }}>YOU · {entry.fix_type||entry.fixType||"inline"}</div>
              <div style={{ fontSize:10,color:t.subtle,lineHeight:1.6 }}>{entry.response}</div>
            </div>
          )}
        </div>
      ))}
      {isPending && (
        <div style={{ background:t.base,border:`1px solid ${t.warn}44`,borderRadius:5,padding:12,animation:"fadein 0.3s" }}>
          <div style={{ display:"flex",alignItems:"center",gap:6,marginBottom:10 }}>
            <div style={{ width:5,height:5,borderRadius:"50%",background:t.warn,animation:"pulse 1.5s infinite",flexShrink:0 }}/>
            <span style={{ fontSize:9,color:t.warn,fontFamily:"monospace",letterSpacing:"0.1em" }}>AWAITING YOUR RESPONSE</span>
          </div>
          <div style={{ display:"grid",gridTemplateColumns:"1fr 1fr",gap:4,marginBottom:10 }}>
            {FIX_OPTIONS.map(o => (
              <button key={o.id} onClick={()=>setFix(o.id)} style={{ padding:"5px 8px",borderRadius:3,cursor:"pointer",textAlign:"left",transition:"all 0.15s",background:fix===o.id?ac+"18":t.surface,border:`1px solid ${fix===o.id?ac:t.hlMed}`,color:fix===o.id?ac:t.muted }}>
                <div style={{ fontSize:8,fontFamily:"monospace",fontWeight:600 }}>{o.label}</div>
                <div style={{ fontSize:7,color:fix===o.id?ac+"aa":t.hlHigh }}>{o.desc}</div>
              </button>
            ))}
          </div>
          <textarea value={resp} onChange={e=>setResp(e.target.value)} placeholder="Your response — agent will resume with this context..." style={{ width:"100%",minHeight:60,padding:"7px 9px",background:t.surface,border:`1px solid ${t.hlMed}`,borderRadius:4,color:t.text,fontSize:10,fontFamily:"monospace",lineHeight:1.6,resize:"vertical",outline:"none" }} onFocus={e=>e.target.style.borderColor=ac} onBlur={e=>e.target.style.borderColor=t.hlMed}/>
          <div style={{ display:"flex",justifyContent:"flex-end",marginTop:8 }}>
            <Btn variant="filled" color={ac} onClick={handle} disabled={!resp.trim()}>Resume agent →</Btn>
          </div>
        </div>
      )}
    </div>
  );
}

// ── Skill Update Proposals ────────────────────────────────────
function SkillUpdateProposals({ proposals, taskId, ac, t }) {
  const [applied, setApplied] = useState({});
  const handleApprove = async (proposal, i, approved) => {
    await api.post("/api/skill-update", {
      task_id: taskId,
      skill_file: proposal.skill_file,
      proposed_addition: proposal.proposed_addition,
      section: proposal.section,
      approved,
    });
    setApplied(prev => ({ ...prev, [i]: approved ? "approved" : "denied" }));
  };
  if(!proposals || proposals.length === 0) return null;
  return (
    <div style={{ marginTop:12,background:t.base,border:`1px solid ${ac}33`,borderLeft:`3px solid ${ac}`,borderRadius:5,padding:14,animation:"fadein 0.4s" }}>
      <div style={{ display:"flex",alignItems:"center",gap:6,marginBottom:10 }}>
        <div style={{ width:5,height:5,borderRadius:"50%",background:ac,animation:"pulse 2s infinite",flexShrink:0 }}/>
        <span style={{ fontSize:9,color:ac,fontFamily:"monospace",letterSpacing:"0.1em" }}>APOLLO · SKILL UPDATE PROPOSALS</span>
      </div>
      {proposals.map((p,i) => (
        <div key={i} style={{ marginBottom:10,paddingBottom:10,borderBottom:i<proposals.length-1?`1px solid ${t.hlMed}`:"none" }}>
          <div style={{ fontSize:8,color:t.muted,marginBottom:4 }}>
            <span style={{ fontFamily:"monospace",color:t.subtle }}>{p.skill_file}</span> · {p.section}
          </div>
          <div style={{ fontSize:10,color:t.subtle,lineHeight:1.6,marginBottom:8 }}>{p.proposed_addition}</div>
          <div style={{ fontSize:8,color:t.muted,marginBottom:8 }}>Reason: {p.reason}</div>
          {applied[i] ? (
            <Tag color={applied[i]==="approved"?t.pine:t.muted}>{applied[i]}</Tag>
          ) : (
            <div style={{ display:"flex",gap:6 }}>
              <Btn color={t.danger} style={{ fontSize:8,padding:"3px 10px" }} onClick={()=>handleApprove(p,i,false)}>Deny</Btn>
              <Btn variant="filled" color={ac} style={{ fontSize:8,padding:"3px 10px" }} onClick={()=>handleApprove(p,i,true)}>Approve → Write to skill</Btn>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

// ── Apollo Review Task ────────────────────────────────────────
function ApolloReviewTask({ task, result, projects, onApprove, onDeny, ac, t }) {
  const [type,     setType]     = useState(result.suggested_type||"bug");
  const [project,  setProject]  = useState(result.suggested_project||task.project||"NEXUS");
  const [team,     setTeam]     = useState(result.suggested_team||"Software");
  const [title,    setTitle]    = useState(result.suggested_title||"");
  const [priority, setPriority] = useState(result.suggested_priority||"medium");
  const [notes,    setNotes]    = useState("");
  const [decided,  setDecided]  = useState(false);
  const handle = (approved) => {
    setDecided(true);
    if(approved) onApprove({ task_id:task.task_id, title, type, project, team, priority, notes });
    else onDeny(task.task_id);
  };
  return (
    <div style={{ marginTop:12,background:t.base,border:`1px solid ${ac}33`,borderLeft:`3px solid ${ac}`,borderRadius:5,padding:14,opacity:decided?0.4:1,transition:"opacity 0.4s",animation:"fadein 0.4s" }}>
      <div style={{ display:"flex",alignItems:"center",gap:6,marginBottom:10 }}>
        <div style={{ width:5,height:5,borderRadius:"50%",background:ac,animation:"pulse 2s infinite",flexShrink:0 }}/>
        <span style={{ fontSize:9,color:ac,fontFamily:"monospace",letterSpacing:"0.1em" }}>APOLLO · LOCAL REVIEW TASK</span>
      </div>
      <div style={{ background:t.surface,border:`1px solid ${t.hlMed}`,borderRadius:4,padding:"8px 10px",marginBottom:12 }}>
        <div style={{ fontSize:8,color:t.muted,letterSpacing:"0.1em",marginBottom:4 }}>FINDINGS SUMMARY</div>
        <div style={{ fontSize:10,color:t.subtle,lineHeight:1.6 }}>{result.summary}</div>
      </div>
      <div style={{ fontSize:8,color:t.muted,marginBottom:10,lineHeight:1.6 }}>Apollo recommends a follow-up ticket. Adjust details and approve or deny.</div>
      <div style={{ display:"grid",gridTemplateColumns:"1fr 1fr",gap:8,marginBottom:4 }}>
        <Sel label="TYPE"     value={type}     onChange={setType}     options={TICKET_TYPES} t={t} ac={ac}/>
        <Sel label="TEAM"     value={team}     onChange={setTeam}     options={TEAMS}        t={t} ac={ac}/>
        <Sel label="PROJECT"  value={project}  onChange={setProject}  options={projects.map(p=>p.key)} t={t} ac={ac}/>
        <Sel label="PRIORITY" value={priority} onChange={setPriority} options={["high","medium","low"]} t={t} ac={ac}/>
      </div>
      <Field label="TICKET TITLE" value={title} onChange={setTitle} placeholder="Ticket title..." t={t} ac={ac}/>
      <Field label="ADDITIONAL NOTES" value={notes} onChange={setNotes} placeholder="Extra context..." t={t} ac={ac} multiline/>
      <div style={{ display:"flex",gap:8,justifyContent:"flex-end",marginTop:4 }}>
        <Btn color={t.danger} onClick={()=>handle(false)}>Deny</Btn>
        <Btn variant="filled" color={ac} onClick={()=>handle(true)} disabled={!title.trim()}>Approve → Create in Jira</Btn>
      </div>
    </div>
  );
}

// ── Task Card ─────────────────────────────────────────────────
function TaskCard({ task, agent, ac, projects, onConfirm, onDispatch, onBlockerRespond, onReviewApprove, onReviewDeny, onStop, t }) {
  const [open, setOpen] = useState(false);
  const isActive  = ["running","testing"].includes(task.status);
  const isBlocked = task.status === "blocked";
  const isReview  = task.status === "review";
  const isStopped = ["stopped","failed"].includes(task.status);
  const isPaused  = task.status === "pending";
  const pc = task.priority==="high" ? t.love : task.priority==="medium" ? t.gold : t.muted;
  const sc = isStopped?t.danger : isBlocked?t.warn : isReview?t.iris : isActive?ac : task.status==="complete"?ac : t.muted;
  const statusLabel = isStopped?"stopped" : isBlocked?"blocked" : isReview?"review" : task.status;
  const hasPending = isBlocked && task.pending_question;
  const project = projects.find(p=>p.key===task.project);
  const blocker_thread = task.blocker_thread || [];

  return (
    <div style={{ background:t.surface,border:`1px solid ${isStopped?t.danger+"55":isBlocked?t.warn+"55":isReview?t.iris+"44":isActive?ac+"44":t.hlMed}`,borderLeft:`3px solid ${isStopped?t.danger:isBlocked?t.warn:isReview?t.iris:ac}`,borderRadius:6,overflow:"hidden",transition:"all 0.3s",boxShadow:isBlocked?`0 2px 20px ${t.warn}10`:isReview?`0 2px 20px ${t.iris}10`:isActive?`0 2px 20px ${ac}10`:"none" }}>
      <div onClick={()=>setOpen(o=>!o)} style={{ padding:"10px 14px",cursor:"pointer",display:"flex",alignItems:"center",gap:8 }}>
        <div style={{ width:7,height:7,borderRadius:"50%",flexShrink:0,background:isStopped?t.danger:isBlocked?t.warn:isReview?t.iris:isActive?ac:t.hlMed,boxShadow:(isBlocked||isReview||isActive)?`0 0 6px ${isStopped?t.danger:isBlocked?t.warn:isReview?t.iris:ac}`:"none",animation:(isBlocked||isActive||isReview)?"pulse 2s infinite":"none" }}/>
        <Tag color={t.muted} bg={t.hlLow} border={t.hlMed}>{task.task_id}</Tag>
        <Tag color={t.muted} bg={t.hlLow} border={t.hlMed}>{project?.name||task.project}</Tag>
        <span style={{ flex:1,fontSize:12,color:t.text,lineHeight:1.3,fontWeight:500 }}>{task.title}</span>
        <div style={{ display:"flex",gap:5,flexShrink:0,alignItems:"center" }}>
          {hasPending && <Tag color={t.warn}>needs response</Tag>}
          {isReview   && <Tag color={t.iris}>review pending</Tag>}
          {isStopped  && <Tag color={t.danger}>stopped</Tag>}
          <Tag color={pc}>{task.priority}</Tag>
          <Tag color={sc}>{statusLabel}</Tag>
          {(isActive||isBlocked) && <button onClick={e=>{ e.stopPropagation(); onStop(task.task_id); }} style={{ fontSize:8,padding:"2px 8px",borderRadius:3,cursor:"pointer",background:"transparent",border:`1px solid ${t.danger}55`,color:t.danger,fontFamily:"monospace",flexShrink:0 }}>Stop</button>}
          <span style={{ fontSize:10,color:t.muted,marginLeft:2 }}>{open?"▲":"▼"}</span>
        </div>
      </div>

      {open && (
        <div style={{ borderTop:`1px solid ${t.hlMed}`,padding:"12px 14px" }}>
          <p style={{ fontSize:11,color:t.subtle,margin:"0 0 14px",lineHeight:1.7 }}>{task.description}</p>

          {/* Pipeline */}
          <div style={{ background:t.base,borderRadius:5,padding:"10px 14px",border:`1px solid ${t.hlMed}`,marginBottom:12 }}>
            <div style={{ fontSize:8,color:t.muted,letterSpacing:"0.14em",marginBottom:8 }}>TEMPORAL WORKFLOW — {task.task_id}</div>
            <MiniPipeline status={task.status} ac={ac} t={t}/>
          </div>

          {/* Blocker thread */}
          {blocker_thread.length > 0 && (
            <BlockerThread
              thread={[
                ...blocker_thread,
                ...(hasPending ? [{ question:task.pending_question, attempted_action:task.pending_action, response:null }] : [])
              ]}
              onRespond={(r,f) => onBlockerRespond(task.task_id, r, f)}
              ac={ac} t={t}
            />
          )}
          {hasPending && blocker_thread.length === 0 && (
            <BlockerThread
              thread={[{ question:task.pending_question, attempted_action:task.pending_action, response:null }]}
              onRespond={(r,f) => onBlockerRespond(task.task_id, r, f)}
              ac={ac} t={t}
            />
          )}

          {/* Skill update proposals */}
          {task.proposed_skill_updates?.length > 0 && (
            <SkillUpdateProposals proposals={task.proposed_skill_updates} taskId={task.task_id} ac={ac} t={t}/>
          )}

          {/* Review task */}
          {isReview && task.result?.needs_ticket && (
            <ApolloReviewTask task={task} result={task.result} projects={projects} onApprove={onReviewApprove} onDeny={onReviewDeny} ac={ac} t={t}/>
          )}

          {/* Actions */}
          {!isBlocked && !isReview && !isStopped && (
            <div style={{ display:"flex",alignItems:"center",justifyContent:"space-between" }}>
              <div style={{ display:"flex",alignItems:"center",gap:6 }}>
                <span style={{ fontSize:9,color:t.muted }}>Apollo</span>
                <span style={{ fontSize:9,color:t.hlHigh }}>→</span>
                {agent ? <Tag color={ac} bg={ac+"12"} border={ac+"30"}>{agent.name}</Tag> : <span style={{ fontSize:9,color:t.muted }}>Unassigned</span>}
                <Tag color={t.muted} bg={t.hlLow} border={t.hlMed}>label:{task.label}</Tag>
              </div>
              {task.status==="pending"   && <Btn color={ac} onClick={()=>onConfirm(task.task_id)}>Confirm →</Btn>}
              {task.status==="confirmed" && <Btn variant="filled" color={ac} onClick={()=>onDispatch(task)}>Dispatch</Btn>}
              {task.status==="running"   && <span style={{ fontSize:9,color:ac,fontFamily:"monospace",display:"flex",alignItems:"center",gap:5 }}><span style={{ animation:"pulse 1.2s infinite" }}>●</span>Executing</span>}
              {task.status==="testing"   && <span style={{ fontSize:9,color:t.iris,fontFamily:"monospace",display:"flex",alignItems:"center",gap:5 }}><span style={{ animation:"pulse 1.6s infinite" }}>●</span>Testing</span>}
              {task.status==="complete"  && <span style={{ fontSize:9,color:ac,fontFamily:"monospace" }}>Complete</span>}
            </div>
          )}
          {isStopped && (
            <div style={{ display:"flex",gap:6 }}>
              <Btn color={ac} onClick={()=>onDispatch(task)}>Re-dispatch</Btn>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ── Skills multiselect ────────────────────────────────────────
function SkillsDropdown({ selected, onChange, skills, t }) {
  const [open,  setOpen]  = useState(false);
  const [query, setQuery] = useState("");
  const ref = useRef(null);
  useEffect(() => {
    const h = e => { if(ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, []);
  const grouped = skills.filter(s => s.label.toLowerCase().includes(query.toLowerCase()) || s.path.toLowerCase().includes(query.toLowerCase()))
    .reduce((a,s) => { if(!a[s.group]) a[s.group]=[]; a[s.group].push(s); return a; }, {});
  const toggle = path => onChange(selected.includes(path) ? selected.filter(p=>p!==path) : [...selected, path]);
  const ac = t.iris;
  return (
    <div ref={ref} style={{ position:"relative",marginBottom:12 }}>
      <div style={{ fontSize:8,color:t.muted,letterSpacing:"0.12em",marginBottom:5 }}>SKILLS</div>
      <div onClick={()=>setOpen(o=>!o)} style={{ padding:"7px 10px",background:t.base,border:`1px solid ${open?t.iris:t.hlMed}`,borderRadius:4,cursor:"pointer",minHeight:36 }}>
        {selected.length===0
          ? <span style={{ fontSize:10,color:t.muted,fontFamily:"monospace" }}>Select skills...</span>
          : <div style={{ display:"flex",flexWrap:"wrap",gap:4 }}>
              {selected.map(p => {
                const sk = skills.find(s=>s.path===p);
                return <span key={p} style={{ fontSize:8,padding:"2px 6px",borderRadius:3,background:t.iris+"18",color:t.iris,border:`1px solid ${t.iris}30`,fontFamily:"monospace",display:"flex",alignItems:"center",gap:4 }}>{sk?.label||p.split("/").pop()}<span onClick={e=>{e.stopPropagation();toggle(p);}} style={{ cursor:"pointer",opacity:0.6,fontSize:10 }}>×</span></span>;
              })}
            </div>
        }
      </div>
      {open && (
        <div style={{ position:"absolute",top:"calc(100% + 4px)",left:0,right:0,zIndex:300,background:t.surface,border:`1px solid ${t.hlMed}`,borderRadius:6,boxShadow:`0 8px 24px #00000044`,overflow:"hidden" }}>
          <div style={{ padding:"8px 10px",borderBottom:`1px solid ${t.hlMed}` }}>
            <input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Filter skills..." autoFocus style={{ width:"100%",background:"transparent",border:"none",color:t.text,fontSize:10,fontFamily:"monospace",outline:"none" }}/>
          </div>
          <div style={{ maxHeight:200,overflowY:"auto",scrollbarWidth:"none" }}>
            {Object.entries(grouped).map(([group, skls]) => (
              <div key={group}>
                <div style={{ padding:"5px 10px",fontSize:7,color:t.muted,letterSpacing:"0.14em",background:t.hlLow }}>{group.toUpperCase()}</div>
                {skls.map(s => {
                  const sel = selected.includes(s.path);
                  return (
                    <div key={s.path} onClick={()=>toggle(s.path)} style={{ padding:"7px 10px",cursor:"pointer",display:"flex",alignItems:"center",gap:8,background:sel?ac+"0A":"transparent",borderLeft:`2px solid ${sel?ac:"transparent"}`,transition:"all 0.15s" }}>
                      <div style={{ width:11,height:11,borderRadius:3,border:`1.5px solid ${sel?ac:t.hlHigh}`,background:sel?ac:"transparent",flexShrink:0,display:"flex",alignItems:"center",justifyContent:"center",fontSize:7,color:t.base }}>{sel&&"✓"}</div>
                      <div>
                        <div style={{ fontSize:10,color:sel?ac:t.subtle }}>{s.label}</div>
                        <div style={{ fontSize:7,color:t.muted,fontFamily:"monospace" }}>{s.path}</div>
                        {!s.exists && <div style={{ fontSize:7,color:t.warn }}>file not found</div>}
                      </div>
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
          <div style={{ padding:"6px 10px",borderTop:`1px solid ${t.hlMed}`,fontSize:8,color:t.muted,display:"flex",justifyContent:"space-between" }}>
            <span>{selected.length} selected</span>
            <span onClick={()=>setOpen(false)} style={{ cursor:"pointer",color:t.iris }}>Done</span>
          </div>
        </div>
      )}
    </div>
  );
}

// ── Agent Modal ───────────────────────────────────────────────
function AgentModal({ agent, skills, onSave, onClose, t }) {
  const isEdit = !!agent;
  const [name,   setName]   = useState(agent?.name||"");
  const [domain, setDomain] = useState(agent?.domain||"");
  const [path,   setPath]   = useState(agent?.agent_md_path||agent?.agentMdPath||"");
  const [sel,    setSel]    = useState(agent?.skills||[]);
  const [labels, setLabels] = useState((agent?.labels||[]).join(", "));
  const [hue,    setHue]    = useState(agent?.hue||"iris");
  const [saving, setSaving] = useState(false);
  const [saved,  setSaved]  = useState(false);
  const ac = RP.dark[HUE_KEY[hue]||hue];
  useEffect(() => { if(!isEdit && name && !path) setPath(`.claude/agents/${name.toLowerCase().replace(/\s+/g,"-")}/Agent.md`); }, [name]);
  const handle = async () => {
    if(!name.trim()||!domain.trim()||!path.trim()) return;
    setSaving(true);
    await api.post("/api/agents", { id:agent?.id, name:name.trim(), domain:domain.trim(), agent_md_path:path.trim(), hue, skills:sel, labels:labels.split(",").map(s=>s.trim().toLowerCase()).filter(Boolean), builtin:agent?.builtin||false });
    setSaving(false); setSaved(true);
    setTimeout(() => onSave(), 600);
  };
  return (
    <div style={{ position:"fixed",inset:0,background:"#00000088",display:"flex",alignItems:"center",justifyContent:"center",zIndex:200 }} onClick={onClose}>
      <div onClick={e=>e.stopPropagation()} style={{ background:t.surface,border:`1px solid ${t.hlMed}`,borderRadius:8,padding:24,width:520,maxWidth:"92vw",maxHeight:"88vh",overflowY:"auto",scrollbarWidth:"none" }}>
        <div style={{ display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:18 }}>
          <span style={{ fontSize:11,color:t.text,fontFamily:"monospace",letterSpacing:"0.14em" }}>{isEdit?"EDIT AGENT":"ADD AGENT"}</span>
          <button onClick={onClose} style={{ background:"transparent",border:`1px solid ${t.hlMed}`,color:t.muted,fontSize:9,padding:"2px 8px",borderRadius:3,cursor:"pointer",fontFamily:"monospace" }}>✕</button>
        </div>
        <div style={{ display:"grid",gridTemplateColumns:"1fr 1fr",gap:10,marginBottom:10 }}>
          {[{l:"NAME",v:name,s:setName,p:"e.g. Atlas"},{l:"DOMAIN",v:domain,s:setDomain,p:"e.g. Firmware Diagnostics"}].map(f=>(
            <div key={f.l}><div style={{ fontSize:8,color:t.muted,letterSpacing:"0.12em",marginBottom:5 }}>{f.l}</div><input value={f.v} onChange={e=>f.s(e.target.value)} placeholder={f.p} style={{ width:"100%",padding:"7px 10px",background:t.base,border:`1px solid ${t.hlMed}`,borderRadius:4,color:t.text,fontSize:10,fontFamily:"monospace",outline:"none" }} onFocus={e=>e.target.style.borderColor=ac} onBlur={e=>e.target.style.borderColor=t.hlMed}/></div>
          ))}
        </div>
        <div style={{ marginBottom:10 }}><div style={{ fontSize:8,color:t.muted,letterSpacing:"0.12em",marginBottom:5 }}>AGENT.MD PATH</div><input value={path} onChange={e=>setPath(e.target.value)} placeholder=".claude/agents/name/Agent.md" style={{ width:"100%",padding:"7px 10px",background:t.base,border:`1px solid ${t.hlMed}`,borderRadius:4,color:t.text,fontSize:10,fontFamily:"monospace",outline:"none" }} onFocus={e=>e.target.style.borderColor=ac} onBlur={e=>e.target.style.borderColor=t.hlMed}/><div style={{ fontSize:8,color:t.muted,marginTop:4 }}>Apollo writes and syncs skills into this file on save.</div></div>
        <SkillsDropdown selected={sel} onChange={setSel} skills={skills} t={t}/>
        <div style={{ marginBottom:10 }}><div style={{ fontSize:8,color:t.muted,letterSpacing:"0.12em",marginBottom:5 }}>ROUTING LABELS</div><input value={labels} onChange={e=>setLabels(e.target.value)} placeholder="cellular, testing" style={{ width:"100%",padding:"7px 10px",background:t.base,border:`1px solid ${t.hlMed}`,borderRadius:4,color:t.text,fontSize:10,fontFamily:"monospace",outline:"none" }} onFocus={e=>e.target.style.borderColor=ac} onBlur={e=>e.target.style.borderColor=t.hlMed}/></div>
        <div style={{ marginBottom:16 }}>
          <div style={{ fontSize:8,color:t.muted,letterSpacing:"0.12em",marginBottom:8 }}>COLOR</div>
          <div style={{ display:"flex",gap:8 }}>{HUES.map(h=>{ const col=RP.dark[HUE_KEY[h]||h]; return <button key={h} onClick={()=>setHue(h)} style={{ width:26,height:26,borderRadius:"50%",border:`2px solid ${hue===h?col:"transparent"}`,background:col+"33",cursor:"pointer",boxShadow:hue===h?`0 0 8px ${col}`:"none",display:"flex",alignItems:"center",justifyContent:"center" }}><div style={{ width:11,height:11,borderRadius:"50%",background:col }}/></button>; })}</div>
        </div>
        {(saving||saved) && <div style={{ marginBottom:12,padding:"7px 10px",borderRadius:4,background:saved?t.pine+"0A":t.warn+"0A",border:`1px solid ${saved?t.pine+"33":t.warn+"33"}`,display:"flex",alignItems:"center",gap:7 }}><div style={{ width:5,height:5,borderRadius:"50%",background:saved?t.pine:t.warn,animation:saving?"pulse 1s infinite":"none",flexShrink:0 }}/><span style={{ fontSize:9,color:saved?t.pine:t.warn,fontFamily:"monospace" }}>{saving?"Apollo syncing Agent.md...":"Agent.md synced — skills written to disk"}</span></div>}
        <div style={{ display:"flex",gap:8,justifyContent:"flex-end" }}>
          <Btn color={t.muted} onClick={onClose}>Cancel</Btn>
          <Btn variant="filled" color={ac} onClick={handle} disabled={!name.trim()||!domain.trim()||!path.trim()||saving}>{saving?"Syncing…":isEdit?"Save changes":"Add agent"}</Btn>
        </div>
      </div>
    </div>
  );
}

// ── Improvement Modal ─────────────────────────────────────────
function ImprovementModal({ taskId, agentName, domain, summary, isFailure, onApprove, onClose, t, ac }) {
  const [title,    setTitle]    = useState(`Improve ${agentName} — ${isFailure?"failure analysis":"optimisation"}`);
  const [notes,    setNotes]    = useState(summary||"");
  const [priority, setPriority] = useState(isFailure?"high":"low");
  const [saving,   setSaving]   = useState(false);
  const handle = async () => {
    setSaving(true);
    await api.post("/api/improvement-tickets", { task_id:taskId, agent_name:agentName, domain, title, notes, priority });
    setSaving(false);
    onApprove();
  };
  return (
    <div style={{ position:"fixed",inset:0,background:"#00000088",display:"flex",alignItems:"center",justifyContent:"center",zIndex:300 }} onClick={onClose}>
      <div onClick={e=>e.stopPropagation()} style={{ background:t.surface,border:`1px solid ${t.hlMed}`,borderRadius:8,padding:24,width:480,maxWidth:"92vw" }}>
        <div style={{ display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:16 }}>
          <span style={{ fontSize:11,color:t.text,fontFamily:"monospace",letterSpacing:"0.14em" }}>CREATE IMPROVEMENT TICKET</span>
          <button onClick={onClose} style={{ background:"transparent",border:`1px solid ${t.hlMed}`,color:t.muted,fontSize:9,padding:"2px 8px",borderRadius:3,cursor:"pointer",fontFamily:"monospace" }}>✕</button>
        </div>
        <div style={{ background:t.base,border:`1px solid ${t.hlMed}`,borderRadius:4,padding:"8px 10px",marginBottom:14 }}>
          <div style={{ fontSize:8,color:t.muted,letterSpacing:"0.1em",marginBottom:3 }}>DESTINATION</div>
          <div style={{ display:"flex",gap:6,alignItems:"center" }}>
            <Tag color={t.iris}>AGENT-OPS</Tag>
            <Tag color={isFailure?t.danger:t.pine}>{isFailure?"failure":"improvement"}</Tag>
            <span style={{ fontSize:8,color:t.muted }}>defined in Apollo skill</span>
          </div>
        </div>
        <div style={{ marginBottom:12 }}>
          <div style={{ fontSize:8,color:t.muted,letterSpacing:"0.1em",marginBottom:5 }}>AGENT</div>
          <div style={{ display:"flex",gap:6 }}><Tag color={ac}>{agentName}</Tag><Tag color={t.subtle} bg={t.hlLow} border={t.hlMed}>{domain}</Tag></div>
        </div>
        <Field label="TITLE" value={title} onChange={setTitle} placeholder="Improvement title..." t={t} ac={ac}/>
        <Sel label="PRIORITY" value={priority} onChange={setPriority} options={["high","medium","low"]} t={t} ac={ac}/>
        <Field label="CONTEXT & NOTES" value={notes} onChange={setNotes} placeholder="What should be improved and why..." t={t} ac={ac} multiline/>
        <div style={{ display:"flex",gap:8,justifyContent:"flex-end" }}>
          <Btn color={t.muted} onClick={onClose}>Cancel</Btn>
          <Btn variant="filled" color={ac} onClick={handle} disabled={!title.trim()||saving}>{saving?"Creating…":"Create in AGENT-OPS →"}</Btn>
        </div>
      </div>
    </div>
  );
}

// ── Mission Control Tab ───────────────────────────────────────
function MissionControl({ tasks, agents, projects, skills, onRefresh, setApolloMsg, ac, t }) {
  const [pf, setPf] = useState("ALL");
  const [lf, setLf] = useState("all");

  const getAgent = useCallback(task => agents.find(a => (a.labels||[]).includes(task.label)), [agents]);

  const handleConfirm = task => setApolloMsg(`${task.task_id} confirmed — click Dispatch to start`);

  const handleDispatch = async task => {
    const agent = getAgent(task);
    if(!agent) return;
    await api.post("/api/dispatch", {
      task_id: task.task_id, project: task.project, label: task.label,
      title: task.title, description: task.description,
      agent_id: agent.id, priority: task.priority,
    });
    setApolloMsg(`Dispatched ${task.task_id} to ${agent.name} — Temporal workflow started`);
    onRefresh();
  };

  const handleBlockerRespond = async (taskId, response, fix_type) => {
    await api.post("/api/blocker-response", { task_id:taskId, response, fix_type });
    setApolloMsg(`${taskId} unblocked — agent resuming`);
    onRefresh();
  };

  const handleStop = async taskId => {
    await api.post("/api/stop", { task_id:taskId, reason:"Manually stopped by user" });
    setApolloMsg(`${taskId} stopped — recorded as failure`);
    onRefresh();
  };

  const handleReviewApprove = async ticketData => {
    await api.post("/api/ticket", ticketData);
    setApolloMsg(`Ticket created — ${ticketData.project} · ${ticketData.type} · ${ticketData.team}`);
    onRefresh();
  };

  const handleReviewDeny = async taskId => {
    setApolloMsg(`${taskId} archived — no ticket created`);
    onRefresh();
  };

  const activeProjects = [...new Set(tasks.map(t=>t.project))];
  const labels = ["all", ...Object.keys({ cellular:1,wifi:1,audio:1,documentation:1,testing:1 })];
  const filtered = tasks.filter(tk => (pf==="ALL"||tk.project===pf) && (lf==="all"||tk.label===lf));
  const stats = {
    pending:  tasks.filter(t=>t.status==="pending").length,
    active:   tasks.filter(t=>["running","testing"].includes(t.status)).length,
    blocked:  tasks.filter(t=>t.status==="blocked").length,
    review:   tasks.filter(t=>t.status==="review").length,
    stopped:  tasks.filter(t=>["stopped","failed"].includes(t.status)).length,
  };
  const fBtn = (label, active, color, onClick) => (
    <button key={label} onClick={onClick} style={{ fontSize:9,padding:"3px 10px",borderRadius:4,cursor:"pointer",fontFamily:"monospace",letterSpacing:"0.08em",background:active?(color||t.iris)+"22":"transparent",border:`1px solid ${active?(color||t.iris):t.hlMed}`,color:active?(color||t.iris):t.muted,transition:"all 0.15s" }}>{label}</button>
  );

  return (
    <div>
      <div style={{ display:"grid",gridTemplateColumns:"1fr 218px",gap:16,alignItems:"start" }}>
        <div>
          <div style={{ display:"flex",gap:5,marginBottom:12,flexWrap:"wrap",alignItems:"center" }}>
            {["ALL",...activeProjects].map(k => fBtn(k, pf===k, t.iris, ()=>setPf(k)))}
            <div style={{ width:1,height:14,background:t.hlMed,margin:"0 3px" }}/>
            {labels.map(l => { const agent=agents.find(a=>(a.labels||[]).includes(l)); return fBtn(l, lf===l, agent?ac(agent.hue):t.iris, ()=>setLf(l)); })}
            <span style={{ marginLeft:"auto",fontSize:8,color:t.muted }}>{filtered.length}/{tasks.length}</span>
          </div>
          <div style={{ display:"flex",flexDirection:"column",gap:6 }}>
            {filtered.length===0
              ? <div style={{ fontSize:10,color:t.muted,padding:32,textAlign:"center",border:`1px dashed ${t.hlMed}`,borderRadius:6 }}>No tasks — dispatch tasks from Projects & Agents or add tickets</div>
              : filtered.map(task => {
                  const agent = getAgent(task);
                  const color = agent ? ac(agent.hue) : t.muted;
                  return (
                    <div key={task.task_id} style={{ animation:"fadein 0.25s ease" }}>
                      <TaskCard task={task} agent={agent} ac={color} projects={projects} onConfirm={handleConfirm} onDispatch={handleDispatch} onBlockerRespond={handleBlockerRespond} onReviewApprove={handleReviewApprove} onReviewDeny={handleReviewDeny} onStop={handleStop} t={t}/>
                    </div>
                  );
                })
            }
          </div>
        </div>

        {/* Sidebar */}
        <div style={{ display:"flex",flexDirection:"column",gap:7 }}>
          <div style={{ background:t.surface,border:`1px solid ${t.hlMed}`,borderRadius:6,padding:"10px 12px" }}>
            <div style={{ display:"flex",gap:0 }}>
              {[{l:"PENDING",v:stats.pending,c:t.muted},{l:"ACTIVE",v:stats.active,c:t.pine},{l:"BLOCKED",v:stats.blocked,c:t.warn},{l:"REVIEW",v:stats.review,c:t.iris},{l:"STOPPED",v:stats.stopped,c:t.danger}].map((s,i) => (
                <div key={s.l} style={{ flex:1,textAlign:"center",padding:"4px 2px",borderLeft:i>0?`1px solid ${t.hlMed}`:"none" }}>
                  <div style={{ fontSize:16,fontWeight:300,color:s.c,lineHeight:1 }}>{s.v}</div>
                  <div style={{ fontSize:6,color:t.muted,letterSpacing:"0.1em",marginTop:2 }}>{s.l}</div>
                </div>
              ))}
            </div>
          </div>
          <div style={{ fontSize:8,color:t.muted,letterSpacing:"0.18em" }}>AGENTS</div>
          {agents.map(agent => {
            const color = ac(agent.hue);
            const activeTasks = tasks.filter(tk => (agent.labels||[]).includes(tk.label) && ["running","testing","blocked","review"].includes(tk.status));
            const isBlocked = activeTasks.some(tk=>tk.status==="blocked");
            const isActive  = activeTasks.length > 0;
            const dotColor  = isBlocked?t.warn:isActive?color:t.hlHigh;
            return (
              <div key={agent.id} style={{ background:t.surface,border:`1px solid ${isBlocked?t.warn+"44":isActive?color+"33":t.hlMed}`,borderRadius:6,padding:"8px 11px",transition:"all 0.3s" }}>
                <div style={{ display:"flex",alignItems:"center",justifyContent:"space-between" }}>
                  <div style={{ display:"flex",alignItems:"center",gap:7 }}>
                    <div style={{ width:6,height:6,borderRadius:"50%",background:dotColor,boxShadow:(isBlocked||isActive)?`0 0 5px ${dotColor}`:"none",animation:(isBlocked||isActive)?"pulse 2s infinite":"none",flexShrink:0 }}/>
                    <div>
                      <div style={{ fontSize:9,fontFamily:"monospace",letterSpacing:"0.1em",fontWeight:600,color:isBlocked?t.warn:isActive?color:t.subtle }}>{agent.name.toUpperCase()}</div>
                      <div style={{ fontSize:7,color:t.muted }}>{agent.domain}</div>
                    </div>
                  </div>
                  <div style={{ fontSize:8,fontFamily:"monospace",color:isBlocked?t.warn:isActive?color:t.hlHigh }}>{isBlocked?"blocked":isActive?`${activeTasks.length} active`:"idle"}</div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

// ── Projects & Agents Tab ─────────────────────────────────────
function ProjectsAgents({ projects, agents, skills, tasks, onToggleProject, onRefreshAgents, ac, t }) {
  const [modal,  setModal]  = useState(null);
  const [actLog, setActLog] = useState([]);

const handleToggle = async (key, active) => {
    const newState = !active;
    await api.post(`/api/projects/${key}/toggle?active=${newState}`, {});
    onToggleProject();
    setActLog(p => [{ msg:`${key} ${newState ? "enabled" : "disabled"}` }, ...p]);
};

  const handleSave = async () => { await onRefreshAgents(); setModal(null); };
  const handleDelete = async id => { await api.delete(`/api/agents/${id}`); onRefreshAgents(); };

  return (
    <div style={{ display:"grid",gridTemplateColumns:"1fr 280px",gap:16,alignItems:"start" }}>
      {modal && <AgentModal agent={modal==="add"?null:modal} skills={skills} onSave={handleSave} onClose={()=>setModal(null)} t={t}/>}

      <div>
        <div style={{ fontSize:8,color:t.muted,letterSpacing:"0.18em",marginBottom:12 }}>JIRA PROJECTS — {projects.filter(p=>p.active).length} ACTIVE</div>
        <div style={{ display:"flex",flexDirection:"column",gap:6 }}>
          {projects.map(proj => {
            const assignedAgents = agents.filter(a => (a.labels||[]).some(l => {
              const tickets = tasks.filter(tk=>tk.project===proj.key);
              return tickets.some(tk=>tk.label===l);
            }));
            return (
              <div key={proj.key} style={{ background:t.surface,border:`1px solid ${proj.active?t.pine+"44":t.hlMed}`,borderLeft:`3px solid ${proj.active?t.pine:t.hlHigh}`,borderRadius:6,padding:"12px 14px",transition:"all 0.3s" }}>
                <div style={{ display:"flex",alignItems:"center",gap:10 }}>
                  <div style={{ flex:1 }}>
                    <div style={{ display:"flex",alignItems:"center",gap:8,marginBottom:3 }}>
                      <span style={{ fontSize:12,color:t.text,fontFamily:"monospace",fontWeight:500 }}>{proj.key}</span>
                      <span style={{ fontSize:10,color:t.subtle }}>{proj.name}</span>
                      <Tag color={proj.active?t.pine:t.muted}>{proj.active?"active":"inactive"}</Tag>
                    </div>
                    <div style={{ fontSize:10,color:t.muted }}>{proj.description}</div>
                    <div style={{ display:"flex",gap:5,marginTop:6,flexWrap:"wrap" }}>
                      {assignedAgents.map(a => <Tag key={a.id} color={ac(a.hue)} bg={ac(a.hue)+"12"} border={ac(a.hue)+"30"}>{a.name}</Tag>)}
                    </div>
                  </div>
                  <button onClick={()=>handleToggle(proj.key,proj.active)} style={{ fontSize:9,padding:"5px 14px",borderRadius:4,cursor:"pointer",fontFamily:"monospace",letterSpacing:"0.08em",background:proj.active?"transparent":t.pine+"18",border:`1px solid ${proj.active?t.danger:t.pine}`,color:proj.active?t.danger:t.pine }}>{proj.active?"Disable":"Enable"}</button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
      <div style={{ display:"flex",flexDirection:"column",gap:8 }}>
        <div style={{ display:"flex",alignItems:"center",justifyContent:"space-between",marginBottom:2 }}>
          <div style={{ fontSize:8,color:t.muted,letterSpacing:"0.18em" }}>GLOBAL AGENTS — {agents.length}</div>
        <span style={{ fontSize:8,color:t.muted,fontFamily:"monospace" }}>edit in agent.py</span>
        </div>
        {agents.map(agent => {
          const color = ac(agent.hue);
          return (
            <div key={agent.id} style={{ background:t.surface,border:`1px solid ${t.hlMed}`,borderLeft:`3px solid ${color}`,borderRadius:6,padding:"9px 12px" }}>
              <div style={{ display:"flex",alignItems:"center",justifyContent:"space-between" }}>
                <div>
                  <div style={{ fontSize:10,fontFamily:"monospace",color,fontWeight:600,letterSpacing:"0.1em" }}>{agent.name.toUpperCase()}</div>
                  <div style={{ fontSize:8,color:t.muted }}>{agent.domain}</div>
                  {agent.agent_md_path && <div style={{ fontSize:7,color:t.hlHigh,fontFamily:"monospace",marginTop:2 }}>{agent.agent_md_path}</div>}
                  <div style={{ display:"flex",gap:4,marginTop:4,flexWrap:"wrap" }}>
                    {(agent.labels||[]).map(l => <Tag key={l} color={color} bg={color+"12"} border={color+"25"}>{l}</Tag>)}
                  </div>
                </div>
                <div style={{ display:"flex",gap:5,flexShrink:0,flexDirection:"column",alignItems:"flex-end" }}>
                  {agent.synced && <Tag color={t.pine}>synced</Tag>}
                <Tag color={t.hlHigh} bg={t.hlLow} border={t.hlMed}>agent.py</Tag>
                </div>
              </div>
            </div>
          );
        })}
        {actLog.length > 0 && (
          <div style={{ background:t.surface,border:`1px solid ${t.hlMed}`,borderRadius:6,padding:"10px 12px",marginTop:4 }}>
            <div style={{ fontSize:8,color:t.muted,letterSpacing:"0.18em",marginBottom:8 }}>APOLLO ACTIVITY</div>
            {actLog.slice(0,5).map((e,i) => <div key={i} style={{ fontSize:8,color:t.subtle,lineHeight:1.6,marginBottom:3,display:"flex",gap:6 }}><span style={{ color:t.hlHigh }}>›</span><span>{e.msg}</span></div>)}
          </div>
        )}
      </div>
    </div>
  );
}

// ── Completed Tab ─────────────────────────────────────────────
function CompletedTab({ completed, agents, ac, t, onImprovementTicket }) {
  const [expanded,     setExpanded]     = useState(null);
  const [pf,           setPf]           = useState("ALL");
  const [improvModal,  setImprovModal]  = useState(null);
  const grouped = completed
    .filter(c => pf==="ALL" || c.task?.project===pf)
    .reduce((a,c) => { const k=c.task?.project||"Unknown"; if(!a[k]) a[k]=[]; a[k].push(c); return a; }, {});
  const projects = ["ALL",...[...new Set(completed.map(c=>c.task?.project).filter(Boolean))]];

  return (
    <div>
      {improvModal && <ImprovementModal {...improvModal} onApprove={()=>{ onImprovementTicket(); setImprovModal(null); }} onClose={()=>setImprovModal(null)} t={t} ac={improvModal.ac}/>}
      <div style={{ display:"flex",gap:5,marginBottom:16,flexWrap:"wrap",alignItems:"center" }}>
        {projects.map(p => <button key={p} onClick={()=>setPf(p)} style={{ fontSize:9,padding:"3px 10px",borderRadius:4,cursor:"pointer",fontFamily:"monospace",letterSpacing:"0.08em",background:pf===p?t.iris+"22":"transparent",border:`1px solid ${pf===p?t.iris:t.hlMed}`,color:pf===p?t.iris:t.muted,transition:"all 0.15s" }}>{p}</button>)}
        <span style={{ marginLeft:"auto",fontSize:8,color:t.muted }}>{completed.length} completed</span>
      </div>
      {completed.length===0 && <div style={{ fontSize:10,color:t.muted,padding:40,textAlign:"center",border:`1px dashed ${t.hlMed}`,borderRadius:6 }}>No completed tasks yet.</div>}
      {Object.entries(grouped).map(([project,items]) => (
        <div key={project} style={{ marginBottom:20 }}>
          <div style={{ fontSize:9,color:t.muted,letterSpacing:"0.16em",marginBottom:8,display:"flex",alignItems:"center",gap:10 }}>
            <span>{project}</span><div style={{ flex:1,height:1,background:t.hlMed }}/><span>{items.length} tasks</span>
          </div>
          <div style={{ display:"flex",flexDirection:"column",gap:5 }}>
            {items.map(c => {
              const agent = agents.find(a=>(a.labels||[]).includes(c.task?.label));
              const color = agent ? ac(agent.hue) : t.muted;
              return (
                <div key={c.task?.id||Math.random()} style={{ background:t.surface,border:`1px solid ${c.stopped?t.danger+"44":t.hlMed}`,borderLeft:`3px solid ${c.stopped?t.danger:color}`,borderRadius:6,overflow:"hidden" }}>
                  <div style={{ padding:"10px 14px",display:"flex",alignItems:"center",gap:8 }}>
                    <div style={{ width:7,height:7,borderRadius:"50%",background:c.stopped?t.danger:color,flexShrink:0 }}/>
                    <Tag color={t.muted} bg={t.hlLow} border={t.hlMed}>{c.task?.id}</Tag>
                    <span style={{ flex:1,fontSize:12,color:t.text,fontWeight:500 }}>{c.task?.title}</span>
                    <div style={{ display:"flex",gap:5,flexShrink:0,alignItems:"center" }}>
                      {agent && <Tag color={color} bg={color+"12"} border={color+"30"}>{agent.name}</Tag>}
                      {c.stopped ? <Tag color={t.danger}>stopped</Tag> : <Tag color={t.pine}>success</Tag>}
                      {c.result?.needs_ticket && <Tag color={t.pine}>ticket created</Tag>}
                      <Btn color={color} style={{ fontSize:7,padding:"2px 7px" }} onClick={()=>setImprovModal({ taskId:c.task?.id,agentName:agent?.name||"Agent",domain:c.task?.label,summary:c.stopped?`Manually stopped: ${c.task?.title}`:c.result?.summary||"",isFailure:!!c.stopped,ac:color })}>Improve →</Btn>
                      <button onClick={()=>setExpanded(expanded===c.task?.id?null:c.task?.id)} style={{ fontSize:9,color:t.muted,background:"transparent",border:"none",cursor:"pointer" }}>{expanded===c.task?.id?"▲":"▼"}</button>
                    </div>
                  </div>
                  {expanded===c.task?.id && (
                    <div style={{ borderTop:`1px solid ${t.hlMed}`,padding:"12px 14px" }}>
                      {c.result && <div style={{ background:t.base,border:`1px solid ${t.hlMed}`,borderRadius:4,padding:"8px 10px",marginBottom:10 }}><div style={{ fontSize:8,color:t.muted,letterSpacing:"0.1em",marginBottom:4 }}>RESULT SUMMARY</div><div style={{ fontSize:10,color:t.subtle,lineHeight:1.6 }}>{c.result.summary}</div></div>}
                      {(c.blocker_thread||[]).length>0 && <div style={{ marginBottom:10 }}><div style={{ fontSize:8,color:t.muted,letterSpacing:"0.1em",marginBottom:6 }}>BLOCKER THREAD ({c.blocker_thread.length} exchange{c.blocker_thread.length>1?"s":""})</div>{c.blocker_thread.map((e,i)=><div key={i} style={{ marginBottom:5,paddingLeft:8,borderLeft:`2px solid ${t.hlMed}` }}><div style={{ fontSize:8,color:t.warn,marginBottom:2 }}>Agent: {e.question}</div>{e.response&&<div style={{ fontSize:8,color:t.subtle }}>You ({e.fix_type}): {e.response}</div>}</div>)}</div>}
                      <div style={{ fontSize:8,color:t.muted }}>Completed {c.completed_at}</div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

// ── Analytics Tab ─────────────────────────────────────────────
function AnalyticsTab({ completed, agents, ac, t, onImprovementTicket }) {
  const [view,        setView]        = useState("agent");
  const [improvModal, setImprovModal] = useState(null);

  const agentStats = agents.map(agent => {
    const agentTasks = completed.filter(c => (agent.labels||[]).includes(c.task?.label));
    const total      = agentTasks.length;
    const stopped    = agentTasks.filter(c=>c.stopped).length;
    const blockers   = agentTasks.reduce((a,c)=>a+(c.blocker_thread||[]).length,0);
    return { agent, total, successful:total-stopped, stopped, blockers, avgBlockers:total>0?(blockers/total).toFixed(1):0 };
  });

  const totalTasks   = completed.length;
  const totalStopped = completed.filter(c=>c.stopped).length;
  const totalSuccess = totalTasks - totalStopped;
  const totalBlockers= completed.reduce((a,c)=>a+(c.blocker_thread||[]).length,0);

  const viewBtn = (id, label) => (
    <button key={id} onClick={()=>setView(id)} style={{ fontSize:9,padding:"3px 12px",borderRadius:4,cursor:"pointer",fontFamily:"monospace",letterSpacing:"0.08em",background:view===id?t.iris+"22":"transparent",border:`1px solid ${view===id?t.iris:t.hlMed}`,color:view===id?t.iris:t.muted,transition:"all 0.15s" }}>{label}</button>
  );

  return (
    <div>
      {improvModal && <ImprovementModal {...improvModal} onApprove={()=>{ onImprovementTicket(); setImprovModal(null); }} onClose={()=>setImprovModal(null)} t={t} ac={improvModal.ac}/>}

      {/* Summary */}
      <div style={{ background:t.surface,border:`1px solid ${t.hlMed}`,borderRadius:6,padding:"14px 20px",marginBottom:16,display:"flex",gap:0 }}>
        {[{l:"TOTAL",v:totalTasks,c:t.subtle},{l:"SUCCESSFUL",v:totalSuccess,c:t.pine},{l:"STOPPED",v:totalStopped,c:t.danger},{l:"BLOCKER EXCHANGES",v:totalBlockers,c:t.warn},{l:"SUCCESS RATE",v:totalTasks>0?`${Math.round((totalSuccess/totalTasks)*100)}%`:"—",c:t.foam}].map((s,i)=>(
          <div key={s.l} style={{ flex:1,textAlign:"center",padding:"6px 4px",borderLeft:i>0?`1px solid ${t.hlMed}`:"none" }}>
            <div style={{ fontSize:20,fontWeight:300,color:s.c,lineHeight:1 }}>{s.v}</div>
            <div style={{ fontSize:7,color:t.muted,letterSpacing:"0.12em",marginTop:3 }}>{s.l}</div>
          </div>
        ))}
      </div>

      <div style={{ display:"flex",gap:5,marginBottom:14 }}>
        {viewBtn("agent","By Agent")}
        {viewBtn("label","By Domain")}
      </div>

      {completed.length===0 && <div style={{ fontSize:10,color:t.muted,padding:40,textAlign:"center",border:`1px dashed ${t.hlMed}`,borderRadius:6 }}>No completed tasks yet — analytics appear as agents complete work.</div>}

      {view==="agent" && (
        <div style={{ display:"flex",flexDirection:"column",gap:8 }}>
          {agentStats.filter(s=>s.total>0||true).map(s => {
            const color = ac(s.agent.hue);
            const rate  = s.total>0 ? Math.round((s.successful/s.total)*100) : null;
            return (
              <div key={s.agent.id} style={{ background:t.surface,border:`1px solid ${s.stopped>0?t.danger+"33":t.hlMed}`,borderLeft:`3px solid ${color}`,borderRadius:6,padding:"12px 14px" }}>
                <div style={{ display:"flex",alignItems:"center",justifyContent:"space-between",marginBottom:10 }}>
                  <div style={{ display:"flex",alignItems:"center",gap:8 }}>
                    <span style={{ fontSize:11,fontFamily:"monospace",fontWeight:600,color,letterSpacing:"0.1em" }}>{s.agent.name.toUpperCase()}</span>
                    <span style={{ fontSize:9,color:t.muted }}>{s.agent.domain}</span>
                  </div>
                  <Btn color={color} style={{ fontSize:8,padding:"3px 10px" }} onClick={()=>setImprovModal({ taskId:null,agentName:s.agent.name,domain:s.agent.domain,summary:`${s.agent.name}: ${s.total} tasks, ${s.stopped} stopped, avg ${s.avgBlockers} blockers/task.`,isFailure:s.stopped>0,ac:color })}>Request improvement →</Btn>
                </div>
                <div style={{ display:"flex",gap:0 }}>
                  {[{l:"TASKS",v:s.total,c:t.subtle},{l:"SUCCESS",v:s.successful,c:t.pine},{l:"STOPPED",v:s.stopped,c:s.stopped>0?t.danger:t.hlHigh},{l:"BLOCKERS",v:s.blockers,c:t.warn},{l:"AVG",v:s.avgBlockers,c:t.gold},{l:"RATE",v:rate!==null?`${rate}%`:"—",c:rate===null?t.muted:rate>=80?t.pine:rate>=50?t.warn:t.danger}].map((st,i)=>(
                    <div key={st.l} style={{ flex:1,textAlign:"center",padding:"6px 4px",borderLeft:i>0?`1px solid ${t.hlMed}`:"none" }}>
                      <div style={{ fontSize:16,fontWeight:300,color:st.c,lineHeight:1 }}>{st.v}</div>
                      <div style={{ fontSize:7,color:t.muted,letterSpacing:"0.1em",marginTop:3 }}>{st.l}</div>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {view==="label" && (
        <div style={{ display:"flex",flexDirection:"column",gap:6 }}>
          {Object.entries(completed.reduce((a,c)=>{ const l=c.task?.label||"unknown"; if(!a[l]) a[l]={total:0,stopped:0}; a[l].total++; if(c.stopped) a[l].stopped++; return a; },{})).map(([label,s]) => {
            const agent = agents.find(a=>(a.labels||[]).includes(label));
            const color = agent ? ac(agent.hue) : t.muted;
            const rate  = s.total>0 ? Math.round(((s.total-s.stopped)/s.total)*100) : null;
            return (
              <div key={label} style={{ background:t.surface,border:`1px solid ${t.hlMed}`,borderLeft:`3px solid ${color}`,borderRadius:6,padding:"12px 14px" }}>
                <div style={{ display:"flex",alignItems:"center",justifyContent:"space-between",marginBottom:8 }}>
                  <div style={{ display:"flex",alignItems:"center",gap:8 }}>
                    <span style={{ fontSize:11,fontFamily:"monospace",fontWeight:600,color,letterSpacing:"0.1em" }}>{label.toUpperCase()}</span>
                    {agent && <Tag color={color} bg={color+"12"} border={color+"30"}>{agent.name}</Tag>}
                  </div>
                  <Btn color={color} style={{ fontSize:8,padding:"3px 10px" }} onClick={()=>setImprovModal({ taskId:null,agentName:agent?.name||label,domain:label,summary:`Domain ${label}: ${s.total} tasks, ${s.stopped} stopped.`,isFailure:s.stopped>0,ac:color })}>Request improvement →</Btn>
                </div>
                <div style={{ display:"flex",gap:0 }}>
                  {[{l:"TASKS",v:s.total,c:t.subtle},{l:"SUCCESS",v:s.total-s.stopped,c:t.pine},{l:"STOPPED",v:s.stopped,c:s.stopped>0?t.danger:t.hlHigh},{l:"RATE",v:rate!==null?`${rate}%`:"—",c:rate===null?t.muted:rate>=80?t.pine:rate>=50?t.warn:t.danger}].map((st,i)=>(
                    <div key={st.l} style={{ flex:1,textAlign:"center",padding:"6px 4px",borderLeft:i>0?`1px solid ${t.hlMed}`:"none" }}>
                      <div style={{ fontSize:16,fontWeight:300,color:st.c,lineHeight:1 }}>{st.v}</div>
                      <div style={{ fontSize:7,color:t.muted,letterSpacing:"0.1em",marginTop:3 }}>{st.l}</div>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ── Root ──────────────────────────────────────────────────────
export default function App() {
  const { t, dark, setDark, ac } = useTheme();
  const [tab,       setTab]       = useState("mission");
  const [tasks,     setTasks]     = useState([]);
  const [completed, setCompleted] = useState([]);
  const [agents,    setAgents]    = useState([]);
  const [projects,  setProjects]  = useState([]);
  const [skills,    setSkills]    = useState([]);
  const [apolloMsg, setApolloMsg] = useState("Connecting to Apollo...");
  const [temporal,  setTemporal]  = useState(null);
  const pollRef = useRef(null);

  // ── Data fetching ─────────────────────────────────────────
  const fetchAll = useCallback(async () => {
    try {
      const [ta, co, ag, pr, sk, ts] = await Promise.all([
        api.get("/api/tasks"),
        api.get("/api/completed"),
        api.get("/api/agents"),
        api.get("/api/projects"),
        api.get("/api/skills"),
        api.get("/api/temporal/status"),
      ]);
      setTasks(ta.tasks || []);
      setCompleted(co.completed || []);
      setAgents(ag.agents || []);
      setProjects(pr.projects || []);
      setSkills(sk.skills || []);
      setTemporal(ts);
      if(apolloMsg === "Connecting to Apollo...") {
        setApolloMsg(`Connected — ${ts.connected?"Temporal online":"Temporal offline"} — ${(ag.agents||[]).length} agents loaded`);
      }
    } catch(e) {
      setApolloMsg("Cannot reach API — is the server running? (make run-server)");
    }
  }, []);

  // Poll every 2 seconds for live task updates
  useEffect(() => {
    fetchAll();
    pollRef.current = setInterval(fetchAll, 2000);
    return () => clearInterval(pollRef.current);
  }, [fetchAll]);

  const wfPaused = tasks.some(t=>t.status==="blocked");

  const TABS = [
    { id:"mission",   label:"Mission Control",   badge:tasks.filter(t=>t.status==="review").length||null },
    { id:"projects",  label:"Projects & Agents" },
    { id:"completed", label:"Completed",         badge:completed.length||null },
    { id:"analytics", label:"Analytics",         badge:completed.filter(c=>c.stopped).length||null },
  ];

  return (
    <div style={{ minHeight:"100vh",background:t.base,color:t.text,fontFamily:"'DM Mono','Fira Code','Courier New',monospace",padding:"22px 26px 40px",transition:"background 0.3s,color 0.3s" }}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=DM+Mono:ital,wght@0,300;0,400;0,500;1,300&display=swap');
        *{box-sizing:border-box}
        ::-webkit-scrollbar{display:none}
        @keyframes pulse{0%,100%{opacity:1}50%{opacity:0.25}}
        @keyframes fadein{from{opacity:0;transform:translateY(4px)}to{opacity:1;transform:translateY(0)}}
        button{transition:all 0.18s ease}
        button:hover{opacity:0.75;transform:translateY(-1px)}
        textarea,input,select{outline:none}
      `}</style>

      {/* Header */}
      <div style={{ display:"flex",alignItems:"flex-start",justifyContent:"space-between",marginBottom:18 }}>
        <div>
          <div style={{ display:"flex",alignItems:"baseline",gap:10,marginBottom:3 }}>
            <h1 style={{ margin:0,fontSize:20,fontWeight:500,letterSpacing:"0.22em",color:t.text,fontFamily:"monospace" }}>APOLLO</h1>
            <span style={{ fontSize:10,color:t.muted,letterSpacing:"0.18em" }}>MISSION CONTROL</span>
          </div>
          <div style={{ fontSize:8,color:t.hlHigh,letterSpacing:"0.16em" }}>MULTI-AGENT ORCHESTRATION · TEMPORAL · JIRA MCP</div>
        </div>
        <div style={{ display:"flex",alignItems:"center",gap:8 }}>
          <div style={{ display:"flex",alignItems:"center",gap:5 }}>
            <div style={{ width:5,height:5,borderRadius:"50%",background:temporal?.connected?t.pine:t.danger }}/>
            <span style={{ fontSize:8,color:t.muted,fontFamily:"monospace" }}>{temporal?.connected?"Temporal online":"Temporal offline"}</span>
          </div>
          <button onClick={()=>setDark(d=>!d)} style={{ fontSize:9,padding:"5px 12px",borderRadius:5,background:"transparent",border:`1px solid ${t.hlMed}`,color:t.subtle,cursor:"pointer",fontFamily:"monospace",letterSpacing:"0.1em" }}>{dark?"Light":"Dark"}</button>
        </div>
      </div>

      {/* Tabs */}
      <div style={{ display:"flex",gap:0,marginBottom:18,borderBottom:`1px solid ${t.hlMed}` }}>
        {TABS.map(tb => (
          <button key={tb.id} onClick={()=>setTab(tb.id)} style={{ fontSize:10,padding:"8px 16px",cursor:"pointer",fontFamily:"monospace",letterSpacing:"0.1em",background:"transparent",border:"none",borderBottom:`2px solid ${tab===tb.id?t.iris:"transparent"}`,color:tab===tb.id?t.iris:t.muted,transition:"all 0.18s",marginBottom:-1,display:"flex",alignItems:"center",gap:5 }}>
            {tb.label}
            {tb.badge ? <span style={{ fontSize:8,padding:"1px 5px",borderRadius:8,background:tb.id==="analytics"?t.danger:t.iris,color:t.base,fontWeight:700 }}>{tb.badge}</span> : null}
          </button>
        ))}
      </div>

      {/* Apollo status */}
      <div style={{ background:t.surface,border:`1px solid ${wfPaused?t.warn+"33":t.hlMed}`,borderRadius:5,padding:"7px 14px",marginBottom:16,display:"flex",alignItems:"center",gap:10,transition:"border-color 0.3s" }}>
        <span style={{ fontSize:9,color:t.iris,letterSpacing:"0.12em",flexShrink:0 }}>Apollo</span>
        <span style={{ fontSize:9,color:t.muted }}>›</span>
        <span style={{ fontSize:10,color:wfPaused?t.warn:t.subtle }}>{apolloMsg}</span>
        <div style={{ marginLeft:"auto",width:5,height:5,borderRadius:"50%",background:wfPaused?t.warn:t.iris,animation:"pulse 3s infinite",transition:"background 0.3s" }}/>
      </div>

      {/* Paused banner */}
      {wfPaused && (
        <div style={{ background:t.warn+"10",border:`1px solid ${t.warn}44`,borderRadius:5,padding:"8px 14px",marginBottom:14,display:"flex",alignItems:"center",gap:10,animation:"fadein 0.3s" }}>
          <div style={{ width:6,height:6,borderRadius:"50%",background:t.warn,animation:"pulse 1.5s infinite",flexShrink:0 }}/>
          <span style={{ fontSize:10,color:t.warn,fontFamily:"monospace" }}>Workflow paused — agent has a question — expand the blocked task to respond</span>
        </div>
      )}

      {tab==="mission"   && <MissionControl tasks={tasks} agents={agents} projects={projects} skills={skills} onRefresh={fetchAll} setApolloMsg={setApolloMsg} ac={ac} t={t}/>}
      {tab==="projects"  && <ProjectsAgents projects={projects} agents={agents} skills={skills} tasks={tasks} onToggleProject={fetchAll} onRefreshAgents={fetchAll} ac={ac} t={t}/>}
      {tab==="completed" && <CompletedTab completed={completed} agents={agents} ac={ac} t={t} onImprovementTicket={fetchAll}/>}
      {tab==="analytics" && <AnalyticsTab completed={completed} agents={agents} ac={ac} t={t} onImprovementTicket={fetchAll}/>}

      <div style={{ marginTop:20,paddingTop:10,borderTop:`1px solid ${t.hlMed}`,display:"flex",justifyContent:"space-between" }}>
        <span style={{ fontSize:8,color:t.hlHigh }}>Apollo v0.1 · Real Temporal backend · {agents.length} agents</span>
        <span style={{ fontSize:8,color:t.hlHigh }}>{new Date().toISOString().slice(0,19).replace("T"," ")} UTC</span>
      </div>
    </div>
  );
}
