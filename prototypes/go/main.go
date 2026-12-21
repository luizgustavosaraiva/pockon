// Service prototype in Go: same behavior as the TypeScript prototype. See ../README.md.
package main

import (
	"context"
	"encoding/json"
	"log"
	"net/http"
	"os"
	"sync"
	"time"

	"github.com/coder/websocket"
	"github.com/jackc/pgx/v5/pgxpool"
)

const (
	sttMs         = 200
	replyFrames   = 25
	frameMs       = 40
	noticeEveryMs = 5000
)

type gadget struct {
	id   string
	conn *websocket.Conn
	mu   sync.Mutex // one writer at a time on the connection
}

func (g *gadget) send(ctx context.Context, t websocket.MessageType, b []byte) error {
	g.mu.Lock()
	defer g.mu.Unlock()
	wctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	return g.conn.Write(wctx, t, b)
}

var (
	db     *pgxpool.Pool
	online sync.Map // id → *gadget
	frame  = func() []byte { b := make([]byte, 121); for i := range b { b[i] = 7 }; b[0] = 0x02; return b }()
)

func answer(ctx context.Context, g *gadget, bytes int) {
	if _, err := db.Exec(ctx, "insert into utterances (gadget_id, bytes) values ($1, $2)", g.id, bytes); err != nil {
		log.Print("answer: ", err)
		return
	}
	time.Sleep(sttMs * time.Millisecond)
	reply, _ := json.Marshal(map[string]any{"type": "reply", "text": "ok", "audio": -1, "format": "opus"})
	if g.send(ctx, websocket.MessageText, reply) != nil {
		return
	}
	for i := 0; i < replyFrames; i++ {
		if g.send(ctx, websocket.MessageBinary, frame) != nil {
			return
		}
		time.Sleep(frameMs * time.Millisecond)
	}
	g.send(ctx, websocket.MessageText, []byte(`{"type":"reply.end"}`))
}

func handle(w http.ResponseWriter, r *http.Request) {
	c, err := websocket.Accept(w, r, nil)
	if err != nil {
		return
	}
	c.SetReadLimit(1 << 20)
	ctx := context.Background()
	g := &gadget{conn: c}
	talking, talkBytes := false, 0
	defer func() {
		if g.id != "" {
			online.Delete(g.id)
			db.Exec(ctx, "update gadgets set online = false, last_seen = now() where id = $1", g.id)
		}
		c.CloseNow()
	}()
	for {
		t, data, err := c.Read(ctx)
		if err != nil {
			return
		}
		if t == websocket.MessageBinary {
			if talking && len(data) > 0 && data[0] == 0x01 {
				talkBytes += len(data) - 1
			}
			continue
		}
		var m struct{ Type, ID, Board string }
		if json.Unmarshal(data, &m) != nil {
			continue
		}
		switch m.Type {
		case "hello":
			g.id = m.ID
			if _, err := db.Exec(ctx, `insert into gadgets (id, board, online, last_seen) values ($1, $2, true, now())
				on conflict (id) do update set online = true, last_seen = now()`, m.ID, m.Board); err != nil {
				log.Print("hello: ", err)
			}
			online.Store(m.ID, g)
			g.send(ctx, websocket.MessageText, []byte(`{"type":"ready","proto":2,"listen":["opus"],"features":["call","notices"]}`))
		case "talk.start":
			talking, talkBytes = true, 0
		case "talk.end":
			talking = false
			go answer(ctx, g, talkBytes)
		}
	}
}

func notices() {
	ctx := context.Background()
	for range time.Tick(noticeEveryMs * time.Millisecond) {
		var gs []*gadget
		var ids []string
		online.Range(func(_, v any) bool { g := v.(*gadget); gs = append(gs, g); ids = append(ids, g.id); return true })
		if len(gs) == 0 {
			continue
		}
		sent := time.Now().UnixMilli()
		if _, err := db.Exec(ctx, "insert into notices (gadget_id, text) select unnest($1::text[]), 'notice'", ids); err != nil {
			log.Print("notices: ", err)
		}
		msg, _ := json.Marshal(map[string]any{"type": "notice", "text": "notice", "sentAt": sent})
		for _, g := range gs {
			go g.send(ctx, websocket.MessageText, msg)
		}
	}
}

func main() {
	url := os.Getenv("DATABASE_URL")
	if url == "" {
		url = "postgres://postgres:proto@127.0.0.1:55432/pockit?pool_max_conns=10"
	}
	var err error
	if db, err = pgxpool.New(context.Background(), url); err != nil {
		log.Fatal(err)
	}
	port := os.Getenv("PORT")
	if port == "" {
		port = "8102"
	}
	go notices()
	http.HandleFunc("/gadget", handle)
	log.Printf("go listening on %s", port)
	log.Fatal(http.ListenAndServe("127.0.0.1:"+port, nil))
}
