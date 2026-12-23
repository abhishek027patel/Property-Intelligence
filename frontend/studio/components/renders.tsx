"use client";

import { useEffect, useState } from "react";
import type { DesignRoom } from "@pi/domain/design";
import type { ShownRender } from "@pi/domain/design-renders";
import { usingApi } from "@/lib/config";
import { errorMessage } from "@/lib/designs";
import { renders, type RenderList } from "@/lib/renders";

const waits = (r: ShownRender) => r.state === "QUEUED" || r.state === "RENDERING";
const WHEN = { DAY: "by day", EVENING: "in the evening", NIGHT: "at night" } as const;

/** The images of a design, looked at again while one is being made. */
function useImages(designId: string) {
  const [list, setList] = useState<RenderList | null>(null), [problem, setProblem] = useState<string | null>(null), [turn, setTurn] = useState(0);
  const busy = !list || list.images.some(waits);
  useEffect(() => {
    if (!usingApi || !busy) return;
    let live = true;
    const timer = setTimeout(() => {
      renders.list(designId).then((l) => { if (live) { setList(l); setProblem(null); setTurn((t) => t + 1); } }, (e: unknown) => { if (live) { setProblem(errorMessage(e)); setTurn((t) => t + 1); } });
    }, turn === 0 ? 0 : 8000);
    return () => { live = false; clearTimeout(timer); };
  }, [designId, busy, turn]);
  return { list, setList, problem };
}

function Made({ designId, image, name }: { designId: string; image: ShownRender; name: string }) {
  const [url, setUrl] = useState<string | null>(null), [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true, made: string | null = null;
    renders.content(designId, image.id).then((b) => { if (live) setUrl((made = URL.createObjectURL(b))); }, () => live && setFailed(true));
    return () => { live = false; if (made) URL.revokeObjectURL(made); };
  }, [designId, image.id]);
  if (!url) return <p className="st-muted" role="status">{failed ? "This image could not be opened." : "Opening the image…"}</p>;
  return (
    <>
      {/* Private, and already on this device: the image service must not see it. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={url} alt={`Conceptual image: ${name}`} width={1600} height={900} />
      <a className="st-link" href={url} download={`conceptual-image-v${image.version}.jpg`}>Save the image</a>
    </>
  );
}

function RenderCard({ designId, image, rooms }: { designId: string; image: ShownRender; rooms: readonly Pick<DesignRoom, "id" | "name">[] }) {
  const room = rooms.find((r) => r.id === image.view.roomId)?.name ?? (image.view.roomId ? "A room" : image.view.roof ? "The house from outside" : "The whole home"), name = `${room} ${WHEN[image.view.time]}, version ${image.version}`;
  return (
    <>
      {image.state === "READY" ? <Made designId={designId} image={image} name={name} />
        : image.state === "FAILED" ? <p>This image could not be made. It does not count towards today’s images.</p>
          : <p role="status">{image.state === "QUEUED" ? "Waiting for its turn." : "Being made. This usually takes a few minutes."} You can keep designing, or close the page: it will be here.</p>}
      <p className="st-render-name"><strong>Conceptual</strong> · {name}</p>
    </>
  );
}

/** One image in the chat, from asking to ready. */
export function RenderInChat({ designId, id, rooms }: { designId: string; id: string; rooms: readonly Pick<DesignRoom, "id" | "name">[] }) {
  const { list, problem } = useImages(designId), image = list?.images.find((i) => i.id === id);
  return <div className="st-render">{image ? <RenderCard designId={designId} image={image} rooms={rooms} /> : problem ? <p className="st-error" role="alert">{problem}</p> : <p className="st-muted" role="status">{list ? "This image was deleted." : "Asking…"}</p>}</div>;
}

/** All images made of this design. */
export default function Renders({ designId, rooms }: { designId: string; rooms: readonly Pick<DesignRoom, "id" | "name">[] }) {
  const { list, setList, problem } = useImages(designId), [wrong, setWrong] = useState<string | null>(null), [sure, setSure] = useState<string | null>(null);
  if (!usingApi) return <p>Photo-quality images can be made once you are signed in. The 3D view shows the same design now.</p>;
  if (!list) return problem ? <p className="st-error" role="alert">{problem}</p> : <p className="st-muted" role="status">Loading…</p>;
  const remove = async (id: string) => {
    setWrong(null);
    try { await renders.remove(designId, id); setList((l) => l && { ...l, images: l.images.filter((i) => i.id !== id) }); } catch (e) { setWrong(errorMessage(e)); }
  };
  return (
    <div className="st-renders">
      <p>{list.available ? `Ask in the chat, such as “a realistic photo of the living room in the evening”, or open 3D and choose your view. ${list.left} of ${list.perDay} left today. The same view is kept, so it is never made twice.` : "New images cannot be made at the moment. The 3D view shows the same design."}</p>
      {wrong && <p className="st-error" role="alert">{wrong}</p>}
      {list.images.length > 0 && <ul>{list.images.map((i) => (
        <li key={i.id} className="st-render"><RenderCard designId={designId} image={i} rooms={rooms} />
          {sure === i.id ? <span><button type="button" className="st-link danger" onClick={() => void remove(i.id)}>Delete it</button> <button type="button" className="st-link" onClick={() => setSure(null)}>Keep it</button></span>
            : <button type="button" className="st-link" onClick={() => setSure(i.id)}>{waits(i) ? "Stop waiting" : "Delete"}</button>}
        </li>
      ))}</ul>}
    </div>
  );
}
