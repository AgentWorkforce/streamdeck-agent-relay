// Run on a Claude key press. Use only the existing accessibility grant.
// No key events, shell input, application launch, or Apple event permissions.
import Foundation
import AppKit
import ApplicationServices

func stop(_ reason:String) -> Never { print(reason); exit(0) }
let home=FileManager.default.homeDirectoryForCurrentUser
struct Session: Decodable {
    let pid: Int32
    let sessionId, cwd, procStart: String
    let startedAt: Int64
}
struct ProcessInfoRow {
    let uid, pid, parent, group, foreground: Int32
    let tty, state, started, executable: String
    var name: String { (executable as NSString).lastPathComponent }
    var isClaude: Bool { name == "claude" || name.hasPrefix("claude-") }
    init?(_ line: Substring) {
        let fields=line.split(maxSplits:12,whereSeparator:{$0.isWhitespace}).map(String.init)
        guard fields.count==13, let u=Int32(fields[0]), let p=Int32(fields[1]),
              let pp=Int32(fields[2]), let g=Int32(fields[3]),let fg=Int32(fields[4]) else {return nil}
        uid=u;pid=p;parent=pp;group=g;foreground=fg;tty=fields[5];state=fields[6]
        started=fields[7...11].joined(separator:" ")
        executable=fields[12].trimmingCharacters(in:.whitespaces)
    }
}
func output(_ file:String,_ args:[String]) -> String {
    let p=Process(), pipe=Pipe()
    p.executableURL=URL(fileURLWithPath:file);p.arguments=args
    p.environment=["LC_ALL":"C","TZ":"UTC","PATH":"/usr/bin:/bin:/usr/sbin:/sbin"]
    p.standardInput=FileHandle.nullDevice;p.standardOutput=pipe;p.standardError=FileHandle.nullDevice
    do {try p.run()} catch {stop("Unavailable")}
    let bytes=pipe.fileHandleForReading.readDataToEndOfFile()
    p.waitUntilExit()
    guard p.terminationStatus==0 else {stop("Stale")}
    return String(decoding:bytes,as:UTF8.self)
}
func processTable() -> [Int32:ProcessInfoRow] {
    let text=output("/bin/ps",["-axww","-o","uid=,pid=,ppid=,pgid=,tpgid=,tty=,stat=,lstart=,comm="])
    var result=[Int32:ProcessInfoRow]()
    for line in text.split(separator:"\n") {
        if let row=ProcessInfoRow(line) {result[row.pid]=row}
    }
    return result
}
func sameProcess(_ row:ProcessInfoRow,_ session:Session) -> Bool {
    row.pid==session.pid && row.uid==Int32(getuid()) && row.isClaude &&
    row.started==session.procStart.split(whereSeparator:{$0.isWhitespace}).joined(separator:" ") &&
    !row.state.hasPrefix("Z") && !row.state.hasPrefix("T")
}
func ownedByTerminal(_ row:ProcessInfoRow,_ terminal:Int32,_ table:[Int32:ProcessInfoRow]) -> Bool {
    var current=row
    for _ in 0..<24 {
        if current.parent==terminal {return true}
        guard let parent=table[current.parent],parent.tty==row.tty else {return false}
        current=parent
    }
    return false
}
func foregroundChain(_ root: ProcessInfoRow, _ table:[Int32:ProcessInfoRow]) -> Set<String> {
    // Only process chains observed in this actual foreground job, never its chosen title.
    var chains:Set<String>=["claude"]
    for p in table.values where p.pid != root.pid && p.tty==root.tty && p.group==root.pid {
        var current=p, names=[String]()
        for _ in 0..<10 {
            names.append(current.name)
            if current.parent==root.pid {
                chains.insert((names+["claude"]).joined(separator:" ◂ "))
                break
            }
            guard let prev=table[current.parent],prev.group==root.pid else {break}
            current=prev
        }
    }
    return chains
}
struct Identity:Equatable {let terminal:Int32;let tty,dir:String;let chains:Set<String>}
func verify(_ id:String,_ pid:Int32,_ start:Int64,_ terminal:Int32) -> Identity {
    let record=home.appendingPathComponent(".claude/sessions/\(pid).json")
    guard let data=try? Data(contentsOf:record),let s=try? JSONDecoder().decode(Session.self,from:data),
          s.sessionId==id,s.pid==pid,s.startedAt==start else {stop("Stale")}
    let table=processTable()
    guard let p=table[pid],sameProcess(p,s) else {stop("Stale")}
    guard p.tty != "??" && p.tty != "?" else {stop("No terminal")}
    guard p.tty.range(of:"^ttys[0-9]+$",options:.regularExpression) != nil,
          let owner=table[terminal],owner.name=="Terminal",owner.uid==p.uid,
          ownedByTerminal(p,terminal,table),p.group==pid,p.foreground==pid else {stop("No match")}
    let candidates=table.values.filter { $0.isClaude && $0.tty.hasPrefix("ttys") && $0.group==$0.foreground && ownedByTerminal($0,terminal,table) }
    guard candidates.count==1,candidates.first?.pid==pid else {stop("Ambiguous")}
    let fds=output("/usr/sbin/lsof",["-a","-nP","-p",String(pid),"-d","cwd,0,1,2","-Ffn"])
    let names=fds.split(separator:"\n").filter{$0.hasPrefix("n")}.map{String($0.dropFirst())}
    guard names.count==4,names.contains(s.cwd),names.filter({$0=="/dev/"+p.tty}).count==3 else {stop("No match")}
    return Identity(terminal:terminal,tty:p.tty,dir:s.cwd,chains:foregroundChain(p,table))
}
func attr(_ e:AXUIElement,_ key:String) -> CFTypeRef? {
    var v:CFTypeRef?
    return AXUIElementCopyAttributeValue(e,key as CFString,&v) == .success ? v:nil
}
func canPress(_ e:AXUIElement,_ name:String) -> Bool {
    var v:CFArray?
    return AXUIElementCopyActionNames(e,&v) == .success && ((v as? [String]) ?? []).contains(name)
}
func matches(_ label:String,_ job:Identity,window:Bool=false) -> Bool {
    var parts=label.components(separatedBy:" — ")
    if window && parts.last?.range(of:"^[0-9]+×[0-9]+$",options:.regularExpression) != nil {parts.removeLast()}
    guard parts.count>=2,let end=parts.last,job.chains.contains(end) else {return false}
    let short=(job.dir as NSString).abbreviatingWithTildeInPath
    return parts[0]==job.dir || parts[0]==short || (window && parts[0]==(job.dir as NSString).lastPathComponent)
}
struct Match {let window:AXUIElement;let tab:AXUIElement?}
func resolve(_ job:Identity) -> Match {
    let app=AXUIElementCreateApplication(job.terminal)
    AXUIElementSetMessagingTimeout(app,0.6)
    guard let windows=attr(app,"AXWindows") as? [AXUIElement],!windows.isEmpty else {stop("No window")}
    var found=[Match]()
    for w in windows {
        guard let children=attr(w,"AXChildren") as? [AXUIElement] else {stop("No match")}
        let groups=children.filter{attr($0,"AXRole") as? String=="AXTabGroup"}
        if groups.isEmpty {
            guard let title=attr(w,"AXTitle") as? String, matches(title,job,window:true),
                  let doc=attr(w,"AXDocument") as? String,let url=URL(string:doc),url.isFileURL,
                  url.standardizedFileURL.path==job.dir else {continue}
            found.append(Match(window:w,tab:nil))
        }
        for group in groups {
            guard let tabs=attr(group,"AXTabs") as? [AXUIElement],!tabs.isEmpty else {stop("No tabs")}
            for tab in tabs {
                guard let label=attr(tab,"AXTitle") as? String else {stop("No match")}
                if matches(label,job) {found.append(Match(window:w,tab:tab))}
            }
        }
    }
    guard found.count==1 else {stop(found.isEmpty ? "No match":"Ambiguous")}
    return found[0]
}
func same(_ a:Match,_ b:Match)->Bool {
    guard CFEqual(a.window,b.window) else {return false}
    switch(a.tab,b.tab){
    case (nil,nil):return true
    case let (x?,y?):return CFEqual(x,y)
    default:return false
    }
}
func supported(_ m:Match) -> Bool {
    guard canPress(m.window,"AXRaise"),attr(m.window,"AXModal") as? Bool != true else {return false}
    if let tab=m.tab {return canPress(tab,"AXPress") && attr(tab,"AXEnabled") as? Bool != false}
    return true
}
func focused(_ app:AXUIElement,_ w:AXUIElement,_ terminal:NSRunningApplication) -> Bool {
    terminal.isActive && NSWorkspace.shared.frontmostApplication?.processIdentifier==terminal.processIdentifier &&
    attr(app,"AXFocusedWindow").map {CFEqual($0,w)} == true && attr(w,"AXMain") as? Bool == true
}
func focus(_ m:Match,_ terminal:NSRunningApplication,_ job:Identity,_ id:String,_ pid:Int32,_ start:Int64) {
    // Terminal can swap the backing NSWindow when a tab is selected. Raising
    // the old window after AXPress would put the previous tab back in front.
    let app=AXUIElementCreateApplication(job.terminal)
    if attr(m.window,"AXMinimized") as? Bool == true {
        guard AXUIElementSetAttributeValue(m.window,"AXMinimized" as CFString,kCFBooleanFalse)==(.success) else {stop("Unavailable")}
    }
    guard AXUIElementPerformAction(m.window,"AXRaise" as CFString) == .success,
          terminal.activate(options:[]) else {stop("Unavailable")}
    for _ in 0..<20 {
        RunLoop.current.run(until:Date().addingTimeInterval(0.04))
        if focused(app,m.window,terminal) {break}
    }
    guard verify(id,pid,start,job.terminal)==job else {stop("Stale")}
    let target=resolve(job)
    guard same(m,target),supported(target),focused(app,target.window,terminal) else {stop("No match")}
    if let tab=target.tab, attr(tab,"AXValue") as? Int != 1 {
        guard AXUIElementPerformAction(tab,"AXPress" as CFString) == .success else {stop("No match")}
    }
    // Re-resolve the unique job in the actual front window, even if the
    // system replaced the tab group. Never retry a press on another tab.
    RunLoop.current.run(until:Date().addingTimeInterval(0.25))
    guard verify(id,pid,start,job.terminal)==job else {stop("Stale")}
    let current=resolve(job)
    guard focused(app,current.window,terminal),
          (target.tab == nil ? same(target,current) : current.tab.map{attr($0,"AXValue") as? Int == 1} == true)
          else {stop("No match")}
    print("Focused")
}
func main() {
    let args=CommandLine.arguments
    guard args.count==6, ["--check","--focus"].contains(args[1]),UUID(uuidString:args[2]) != nil,
          let pid=Int32(args[3]),pid>1,let start=Int64(args[4]),start>0 else {stop("Unavailable")}
    let apps=NSRunningApplication.runningApplications(withBundleIdentifier:"com.apple.Terminal")
    let terminal=apps.count==1 ? apps[0].processIdentifier : -1
    let job=verify(args[2],pid,start,terminal)
    // The terminal Relay saw the process in, when it knows.
    guard args[5].isEmpty || args[5]=="/dev/"+job.tty else {stop("Stale")}
    guard AXIsProcessTrusted() else {stop("No access")}
    let first=resolve(job)
    guard supported(first) else {stop("Unavailable")}
    let checked=verify(args[2],pid,start,terminal)
    guard checked==job else {stop("Stale")}
    let final=resolve(checked)
    guard same(first,final),supported(final),!apps[0].isTerminated else {stop("Stale")}
    if args[1]=="--check" {stop("Matched")}
    focus(final,apps[0],job,args[2],pid,start)
}
main()
