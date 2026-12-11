$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, System.Windows.Forms, System.Drawing
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class QqMouse {
  [DllImport("user32.dll")] public static extern void mouse_event(uint f, uint dx, uint dy, uint d, UIntPtr e);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] public static extern bool AttachThreadInput(uint idAttach, uint idAttachTo, bool fAttach);
  [DllImport("user32.dll")] public static extern bool BringWindowToTop(IntPtr h);
  [DllImport("kernel32.dll")] public static extern uint GetCurrentThreadId();
  public static bool Force(IntPtr h) {
    IntPtr fg = GetForegroundWindow();
    uint fgPid;
    uint fgThread = GetWindowThreadProcessId(fg, out fgPid);
    uint self = GetCurrentThreadId();
    bool attached = fgThread != self && AttachThreadInput(self, fgThread, true);
    bool ok = SetForegroundWindow(h);
    BringWindowToTop(h);
    if (attached) AttachThreadInput(self, fgThread, false);
    return ok;
  }
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  public static uint ForegroundProcess() {
    uint pid;
    GetWindowThreadProcessId(GetForegroundWindow(), out pid);
    return pid;
  }
  [DllImport("user32.dll")] public static extern int GetSystemMetrics(int i);
  static void Move(int x, int y) {
    uint ax = (uint)(x * 65535 / (GetSystemMetrics(0) - 1));
    uint ay = (uint)(y * 65535 / (GetSystemMetrics(1) - 1));
    mouse_event(0x8001u, ax, ay, 0, UIntPtr.Zero);
  }
  public static void Hover(int x, int y) {
    Move(x + 8, y + 8);
    System.Threading.Thread.Sleep(50);
    Move(x, y);
  }
  public static void Click(int x, int y, bool right) {
    Hover(x, y);
    System.Threading.Thread.Sleep(150);
    uint down = right ? 0x0008u : 0x0002u;
    uint up = right ? 0x0010u : 0x0004u;
    mouse_event(down, 0, 0, 0, UIntPtr.Zero);
    System.Threading.Thread.Sleep(60);
    mouse_event(up, 0, 0, 0, UIntPtr.Zero);
  }
  public static void Down() { mouse_event(0x0002u, 0, 0, 0, UIntPtr.Zero); }
  public static void Up() { mouse_event(0x0004u, 0, 0, 0, UIntPtr.Zero); }
  [DllImport("user32.dll")] public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);
  public static void KeyDown(byte vk) { keybd_event(vk, 0, 0, UIntPtr.Zero); }
  public static void KeyUp(byte vk) { keybd_event(vk, 0, 2, UIntPtr.Zero); }
}
'@

$AE = [System.Windows.Automation.AutomationElement]
$Walker = [System.Windows.Automation.TreeWalker]::RawViewWalker
$All = [System.Windows.Automation.Condition]::TrueCondition
$CountPattern = '^\(\d+人?\)$'

$Utf8 = New-Object Text.UTF8Encoding $false
$Reader = New-Object IO.StreamReader([Console]::OpenStandardInput(), $Utf8)
$Out = [Console]::OpenStandardOutput()

function Write-Line($value) {
  $bytes = $Utf8.GetBytes(($value | ConvertTo-Json -Compress -Depth 6) + "`n")
  $Out.Write($bytes, 0, $bytes.Length)
  $Out.Flush()
}

function Cond($property, $value) { New-Object System.Windows.Automation.PropertyCondition($property, $value) }

function By-Class($root, $class) { $root.FindFirst('Descendants', (Cond $AE::ClassNameProperty $class)) }

function Raw-First($root, [scriptblock]$match) {
  $stack = New-Object System.Collections.Stack
  $stack.Push($root)
  while ($stack.Count -gt 0) {
    $node = $stack.Pop()
    if (& $match $node) { return $node }
    $child = $Walker.GetLastChild($node)
    while ($child -ne $null) {
      $stack.Push($child)
      $child = $Walker.GetPreviousSibling($child)
    }
  }
  return $null
}

function Raw-ByClass($root, $class) { Raw-First $root { param($e) $e.Current.ClassName -eq $class } }

function Raw-All($root, [scriptblock]$filter) {
  $found = New-Object System.Collections.Generic.List[object]
  [void](Raw-First $root { param($e) if (& $filter $e) { $found.Add($e) }; $false })
  $found
}

function Raw-Texts($root) {
  $names = New-Object System.Collections.Generic.List[string]
  [void](Raw-First $root { param($e) if ($e.Current.ControlType -eq [System.Windows.Automation.ControlType]::Text -and $e.Current.Name -ne '') { $names.Add($e.Current.Name) }; $false })
  $names
}

function By-ClassLike($root, $pattern) {
  $root.FindAll('Descendants', $All) | Where-Object { $_.Current.ClassName -like $pattern } | Select-Object -First 1
}

function Wait-For([scriptblock]$probe, [int]$ms = 3000) {
  $deadline = [DateTime]::Now.AddMilliseconds($ms)
  do {
    $found = & $probe
    if ($found) { return $found }
    Start-Sleep -Milliseconds 100
  } while ([DateTime]::Now -lt $deadline)
  return $null
}

function Main-Window {
  $pids = @(Get-Process QQ -ErrorAction SilentlyContinue | ForEach-Object { $_.Id })
  if ($pids.Count -eq 0) { throw 'QQ 没有运行' }
  $win = $AE::RootElement.FindAll('Children', $All) | Where-Object { $pids -contains $_.Current.ProcessId -and $_.Current.Name -eq 'QQ' } | Select-Object -First 1
  if (-not $win) { throw '找不到 QQ 主窗口' }
  $pattern = $win.GetCurrentPattern([System.Windows.Automation.WindowPattern]::Pattern)
  if ($pattern.Current.WindowVisualState -eq 'Minimized') { $pattern.SetWindowVisualState('Normal') }
  [void][QqMouse]::SetForegroundWindow([IntPtr]$win.Current.NativeWindowHandle)
  $null = $win.FindAll('Descendants', $All).Count
  $win
}

function Text-Children($element) {
  $names = @()
  $child = $Walker.GetFirstChild($element)
  while ($child -ne $null) {
    if ($child.Current.ControlType -eq [System.Windows.Automation.ControlType]::Text -and $child.Current.Name -notmatch $CountPattern) { $names += $child.Current.Name }
    $child = $Walker.GetNextSibling($child)
  }
  $names -join ''
}

function Current-Chat($win) {
  $header = By-Class $win 'chat-header__contact-name'
  if (-not $header) { return '' }
  $texts = Text-Children $header
  if ($texts -ne '') { return $texts }
  $header.Current.Name
}

function Center($element) {
  $rect = $element.Current.BoundingRectangle
  @([int]($rect.X + $rect.Width / 2), [int]($rect.Y + $rect.Height / 2))
}

function Invoke-Element($element) {
  $element.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke()
}

function Open-FromList($win, $name) {
  # 新版 QQ 的会话列表容器不一定叫「会话列表」，这里直接全窗口找会话项，兼容不同版本
  $items = $win.FindAll('Descendants', $All) | Where-Object { $_.Current.ClassName -like 'recent-contact-item*' }
  foreach ($item in $items) {
    $info = Raw-ByClass $item 'item__info'
    if ($info -and (Text-Children $info) -eq $name) {
      Invoke-Element $item
      return $true
    }
  }
  return $false
}

function Open-FromSearch($win, $name, $kind) {
  $box = By-Class $win 'q-search main-search__search-input'
  if (-not $box) { throw '找不到搜索框' }
  $edit = $box.FindFirst('Descendants', (Cond $AE::ControlTypeProperty ([System.Windows.Automation.ControlType]::Edit)))
  if (-not $edit) {
    # 兜底：QQ 新版搜索框的 Edit 可能直接挂在窗口下（名字就是「搜索」）
    $edit = $win.FindFirst('Descendants', (Cond $AE::NameProperty '搜索'))
    if (-not $edit) { $edit = $win.FindFirst('Descendants', (Cond $AE::ControlTypeProperty ([System.Windows.Automation.ControlType]::Edit))) }
  }
  if (-not $edit) { throw '找不到搜索输入框' }
  $edit.SetFocus()
  $edit.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern).SetValue($name)
  $section = if ($kind -eq 'group') { '群聊' } else { '联系人' }
  $target = Wait-For {
    $first = $win.FindAll('Descendants', (Cond $AE::ControlTypeProperty ([System.Windows.Automation.ControlType]::ListItem))) | Where-Object { $_.Current.ClassName -like 'list-item search-result-item*' } | Select-Object -First 1
    if (-not $first) { return $null }
    $view = $first
    while ($view -and $view.Current.AutomationId -ne 'searchResultScrollView') { $view = $Walker.GetParent($view) }
    if (-not $view) { return $null }
    $inSection = $false
    $child = $Walker.GetFirstChild($view)
    while ($child -ne $null) {
      if ($child.Current.ControlType -eq [System.Windows.Automation.ControlType]::Text) { $inSection = $child.Current.Name -eq $section }
      elseif ($inSection) {
        $candidates = if ($child.Current.ClassName -like 'list-item search-result-item*') { @($child) } else { @($child.FindAll('Children', $All)) }
        foreach ($node in $candidates) {
          $info = Raw-ByClass $node 'list-item__info'
          $firstText = if ($info) { $Walker.GetFirstChild($info) } else { $null }
          if ($firstText -and $firstText.Current.Name -eq $name) { return $node }
        }
      }
      $child = $Walker.GetNextSibling($child)
    }
    return $null
  } 4000
  if (-not $target) {
    $edit.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern).SetValue('')
    [System.Windows.Forms.SendKeys]::SendWait('{ESC}')
    return $false
  }
  Invoke-Element $target
  return $true
}

function Open-Chat($win, $chat) {
  if ((Current-Chat $win) -eq $chat.name) { return 'already' }
  $how = 'list'
  if (-not (Open-FromList $win $chat.name)) {
    $how = 'search'
    if (-not (Open-FromSearch $win $chat.name $chat.kind)) { throw "会话列表和搜索里都找不到「$($chat.name)」" }
  }
  $ok = Wait-For { if ((Current-Chat $win) -eq $chat.name) { $true } } 3000
  if (-not $ok) { throw "打开「$($chat.name)」后标题是「$(Current-Chat $win)」" }
  $how
}

function Editor($win) {
  $editor = By-ClassLike $win 'ProseMirror*'
  if (-not $editor) { throw '找不到输入框' }
  $editor
}

function Paste-Text($text) {
  [System.Windows.Forms.Clipboard]::SetText($text)
  [System.Windows.Forms.SendKeys]::SendWait('^v')
  Start-Sleep -Milliseconds 150
}

function Editor-Body($editor) {
  $parts = New-Object System.Collections.Generic.List[string]
  try {
    $value = $editor.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern)
    $got = [string]$value.Current.Value
    if ($got -ne '') { $parts.Add($got) }
  } catch {}
  try {
    $pattern = $editor.GetCurrentPattern([System.Windows.Automation.TextPattern]::Pattern)
    $got = [string]$pattern.DocumentRange.GetText(4000)
    if ($got -ne '') { $parts.Add($got) }
  } catch {}
  foreach ($name in @(Raw-Texts $editor)) {
    if ($name) { $parts.Add([string]$name) }
  }
  $own = [string]$editor.Current.Name
  if ($own -ne '') { $parts.Add($own) }
  return (($parts -join '') -replace '\s', '')
}

function Focus-Editor($win) {
  $editor = Editor $win
  $rect = $editor.Current.BoundingRectangle
  if (-not $rect.IsEmpty -and $rect.Width -gt 8 -and $rect.Height -gt 8) {
    $x = [int]($rect.X + [Math]::Min(96, $rect.Width / 2))
    $y = [int]($rect.Bottom - 16)
    if ($y -le $rect.Top) { $y = [int]($rect.Y + $rect.Height / 2) }
    [QqMouse]::Click($x, $y, $false)
  } else {
    $editor.SetFocus()
    Start-Sleep -Milliseconds 120
  }
  [System.Windows.Forms.SendKeys]::SendWait('^{END}')
  return (Editor $win)
}

function Clear-Editor($win) {
  for ($round = 1; $round -le 3; $round++) {
    [void](Focus-Editor $win)
    [System.Windows.Forms.SendKeys]::SendWait('^a')
    Start-Sleep -Milliseconds 60
    [System.Windows.Forms.SendKeys]::SendWait('{DELETE}')
    Start-Sleep -Milliseconds 150
    if ((Editor-Body (Editor $win)) -eq '') { return $true }
  }
  return $false
}

function Paste-Body($win, $text, $job = $null) {
  $probe = ($text -replace '\s', '')
  if ($probe.Length -gt 16) { $probe = $probe.Substring(0, 16) }
  if ($probe.Length -eq 0) {
    [void](Focus-Editor $win)
    Paste-Text $text
    return
  }
  for ($attempt = 1; $attempt -le 2; $attempt++) {
    $editor = Focus-Editor $win
    if ($attempt -gt 1) {
      # 上一次可能其实已经粘上了，只是界面卡、读回慢；先认一下，别叠第二遍
      if ((Editor-Body $editor).Contains($probe)) { return }
      # 确实没贴上：先彻底清空，清不干净就别重贴，宁可不发也不能叠成两遍
      if (-not (Clear-Editor $win)) { throw '正文没有进输入框，输入框也清不干净，已取消发送' }
      $editor = Editor $win
      if ($job) {
        if ($job.reply) {
          Quote-Message $win $job.reply
          [void](Focus-Editor $win)
        }
        foreach ($entry in @($job.at | Where-Object { $_ })) { Mention $win $entry }
      }
    }
    $before = Editor-Body $editor
    Paste-Text $text
    $deadline = [DateTime]::Now.AddMilliseconds(2200)
    do {
      $body = Editor-Body (Editor $win)
      if ($body.Contains($probe) -and $body.Length -gt $before.Length) { return }
      Start-Sleep -Milliseconds 100
    } while ([DateTime]::Now -lt $deadline)
  }
  $editor = Editor $win
  $close = Raw-First $editor { param($e) @('关闭', '取消引用') -contains [string]$e.Current.Name }
  if ($close) { try { Invoke-Element $close } catch {} }
  try { $editor.SetFocus() } catch {}
  [System.Windows.Forms.SendKeys]::SendWait('{ESC}^a{DELETE}')
  throw '正文没有进输入框，已取消发送'
}

function Paste-Files($paths) {
  $files = New-Object System.Collections.Specialized.StringCollection
  foreach ($path in $paths) { [void]$files.Add($path) }
  [System.Windows.Forms.Clipboard]::SetFileDropList($files)
  [System.Windows.Forms.SendKeys]::SendWait('^v')
  Start-Sleep -Milliseconds 1000
}

function Scroll-Latest($list) {
  $root = Raw-First $list { param($e) $e.Current.AutomationId -eq 'ml-root' }
  if (-not $root) { return }
  $pattern = try { $root.GetCurrentPattern([System.Windows.Automation.ScrollPattern]::Pattern) } catch { $null }
  if (-not $pattern -or -not $pattern.Current.VerticallyScrollable) { return }
  try {
    $pattern.SetScrollPercent(-1, 100)
    return
  } catch {}
  for ($i = 0; $i -lt 30; $i++) {
    if ($pattern.Current.VerticalScrollPercent -ge 99) { return }
    $pattern.Scroll('NoAmount', 'LargeIncrement')
    Start-Sleep -Milliseconds 80
  }
}

function Quote-Message($win, $id) {
  $list = $win.FindFirst('Descendants', (Cond $AE::NameProperty '消息列表'))
  if (-not $list) { throw '找不到消息列表' }
  $item = Find-Message $list $id 15
  if (-not $item) { throw "被回复的消息 $id 往上翻了 15 秒也没找到" }
  $bubble = Raw-First $item { param($e) $e.Current.ClassName -like 'message-content*' }
  if (-not $bubble) { $bubble = $item }
  $view = $list.Current.BoundingRectangle
  $visible = {
    $r = $bubble.Current.BoundingRectangle
    if (-not $r.IsEmpty -and $r.Top -ge $view.Top -and $r.Bottom -le $view.Bottom) { $true }
  }
  if (-not (& $visible)) {
    try { $item.GetCurrentPattern([System.Windows.Automation.ScrollItemPattern]::Pattern).ScrollIntoView() } catch {}
    if (-not (Wait-For $visible 1500)) { throw "被回复的消息 $id 滚动后仍不在可见区域" }
  }
  $xy = Center $bubble
  [QqMouse]::Click($xy[0], $xy[1], $true)
  $menu = Wait-For {
    $AE::RootElement.FindAll('Descendants', (Cond $AE::NameProperty '引用')) | Where-Object { $_.Current.ClassName -like 'q-context-menu-item*' } | Select-Object -First 1
  } 2000
  if (-not $menu) {
    [System.Windows.Forms.SendKeys]::SendWait('{ESC}')
    throw '右键菜单里没有「引用」'
  }
  Invoke-Element $menu
  Scroll-Latest $list
  $before = ''
  try { $before = Editor-Body (Editor $win) } catch { $before = '' }
  $settled = Wait-For {
    try {
      $body = Editor-Body (Editor $win)
      if ($body -ne $before) { $true }
    } catch {}
  } 1200
  if (-not $settled) { Start-Sleep -Milliseconds 300 }
}

function Mention($win, $names) {
  $candidates = @($names) | Where-Object { $_ -ne $null -and "$_" -ne '' }
  if ($candidates.Count -eq 0) { return }
  $find = {
    $panelItems = $win.FindAll('Descendants', $All) | Where-Object { $_.Current.ClassName -like '*editor-at-panel__item*' }
    $panelItems | Where-Object {
      $text = (Raw-Texts $_) -join ' '
      @($candidates | Where-Object { $text -like "*$_*" }).Count -gt 0
    } | Select-Object -First 1
  }
  [System.Windows.Forms.SendKeys]::SendWait('@')
  $pick = Wait-For $find 2000
  if (-not $pick) {
    $first = [string]$candidates[0]
    $escaped = $first -replace '([+^%~(){}])', '{$1}'
    [System.Windows.Forms.SendKeys]::SendWait($escaped)
    $pick = Wait-For $find 2000
  }
  if (-not $pick) {
    [System.Windows.Forms.SendKeys]::SendWait('{ESC}{BACKSPACE}')
    throw "@ 列表里找不到「$($candidates -join ' / ')」"
  }
  Invoke-Element $pick
  Start-Sleep -Milliseconds 150
}

function Send($win, $job) {
  $opened = Open-Chat $win $job.chat
  $editor = Editor $win
  $editor.SetFocus()
  Start-Sleep -Milliseconds 100
  [System.Windows.Forms.SendKeys]::SendWait('^a{DELETE}')
  if ($job.reply) {
    Quote-Message $win $job.reply
    [void](Focus-Editor $win)
  }
  foreach ($entry in @($job.at | Where-Object { $_ })) { Mention $win $entry }
  if ($job.text) { Paste-Body $win $job.text $job }
  $images = @($job.images | Where-Object { $_ })
  if ($images.Count -gt 0) { Paste-Files $images }
  $now = Current-Chat $win
  if ($now -ne $job.chat.name) {
    [System.Windows.Forms.SendKeys]::SendWait('^a{DELETE}')
    throw "发送前聊天变成了「$now」，已清空输入框，没有发送"
  }
  [System.Windows.Forms.SendKeys]::SendWait('{ENTER}')
  @{ ok = $true; opened = $opened }
}

function Send-File($win, $job) {
  $opened = Open-Chat $win $job.chat
  $button = Wait-For { @(Raw-All $win { param($e) $e.Current.ControlType -eq [System.Windows.Automation.ControlType]::Button -and $e.Current.Name -eq '文件' }) | Select-Object -First 1 } 4000
  if (-not $button) { throw '找不到输入框上方的「文件」按钮' }
  Bring-Front $button
  $xy = Center $button
  [QqMouse]::Click($xy[0], $xy[1], $false)
  $dialog = Wait-For { Raw-First $win { param($e) $e.Current.ClassName -eq '#32770' } } 6000
  if (-not $dialog) { throw '点「文件」后没有出现选择文件的对话框' }
  [void][QqMouse]::SetForegroundWindow([IntPtr]$dialog.Current.NativeWindowHandle)
  [void][QqMouse]::Force([IntPtr]$dialog.Current.NativeWindowHandle)
  Start-Sleep -Milliseconds 400
  [System.Windows.Forms.SendKeys]::SendWait('%n')
  Start-Sleep -Milliseconds 200
  Paste-Text $job.path
  Start-Sleep -Milliseconds 300
  [System.Windows.Forms.SendKeys]::SendWait('{ENTER}')
  $closed = Wait-For { if (-not (Raw-First $win { param($e) $e.Current.ClassName -eq '#32770' })) { $true } } 8000
  if (-not $closed) { throw '选择文件后对话框没有关闭' }
  # 新版客户端选完文件还会弹一个「发送给 xx」确认框，不点它会停在待发送状态
  $confirm = Wait-For {
    Raw-First $win {
      param($e)
      $e.Current.ControlType -eq [System.Windows.Automation.ControlType]::Button -and
      "$($e.Current.ClassName)" -like 'q-button*' -and
      "$($e.Current.Name)" -like '发送*'
    }
  } 4000
  if ($confirm) {
    Invoke-Element $confirm
    Start-Sleep -Milliseconds 600
  }
  @{ ok = $true; opened = $opened; confirm = [bool]$confirm }
}

function Send-Voice($win, $job) {
  $opened = Open-Chat $win $job.chat
  $button = Wait-For { @(Raw-All $win { param($e) $e.Current.ControlType -eq [System.Windows.Automation.ControlType]::Button -and $e.Current.Name -eq '语音消息' }) | Select-Object -First 1 } 4000
  if (-not $button) { throw '找不到输入框上方的「语音消息」按钮' }
  Bring-Front $button
  $xy = Center $button
  [QqMouse]::Click($xy[0], $xy[1], $false)
  Start-Sleep -Milliseconds 800
  $mic = Wait-For { Raw-First $win { param($e) $e.Current.ClassName -eq 'micro-icon' } } 4000
  if (-not $mic) { throw '点了「语音消息」后没有出现录音按钮' }
  Bring-Front $mic
  $mp = Center $mic
  [QqMouse]::Hover($mp[0], $mp[1])
  Start-Sleep -Milliseconds 200
  [QqMouse]::Down()
  try {
    Start-Sleep -Milliseconds 350
    $player = New-Object System.Media.SoundPlayer $job.path
    $player.PlaySync()
    Start-Sleep -Milliseconds 350
  } finally {
    [QqMouse]::Up()
  }
  Start-Sleep -Milliseconds 1800
  try {
    [QqMouse]::Force([IntPtr]$win.Current.NativeWindowHandle)
    Start-Sleep -Milliseconds 300
    $quit = Wait-For { Raw-First $win { param($e) $e.Current.ClassName -eq 'link-btn' -and $e.Current.Name -eq '退出' } } 1500
    if ($quit) {
      $qc = Center $quit
      [QqMouse]::Click($qc[0], $qc[1], $false)
      Start-Sleep -Milliseconds 600
    }
    if (Raw-First $win { param($e) $e.Current.ClassName -eq 'audio-msg-input' }) {
      [System.Windows.Forms.SendKeys]::SendWait('{ESC}')
      Start-Sleep -Milliseconds 500
    }
    $editor = Editor $win
    $editor.SetFocus()
  } catch {}
  @{ ok = $true; opened = $opened }
}

function Qq-Windows {
  $pids = @(Get-Process QQ -ErrorAction SilentlyContinue | ForEach-Object { $_.Id })
  @($AE::RootElement.FindAll('Children', $All) | Where-Object { $pids -contains $_.Current.ProcessId })
}

function Close-Window($window) {
  $window.GetCurrentPattern([System.Windows.Automation.WindowPattern]::Pattern).Close()
}

function Find-Message($list, $id, [int]$seconds = 10) {
  $root = Raw-First $list { param($e) $e.Current.AutomationId -eq 'ml-root' }
  $pattern = if ($root) { try { $root.GetCurrentPattern([System.Windows.Automation.ScrollPattern]::Pattern) } catch { $null } } else { $null }
  $deadline = [DateTime]::Now.AddSeconds($seconds)
  while ($true) {
    $item = Raw-First $list { param($e) $e.Current.AutomationId -eq "$id" }
    if ($item -or -not $pattern) { return $item }
    if ([DateTime]::Now -ge $deadline) { return $null }
    if ($pattern.Current.VerticalScrollPercent -le 0) {
      Start-Sleep -Milliseconds 500
      if ($pattern.Current.VerticalScrollPercent -le 0) { return $null }
    }
    $pattern.Scroll('NoAmount', 'LargeDecrement')
    Start-Sleep -Milliseconds 300
  }
}

function Open-Forward($win, $job) {
  [void](Open-Chat $win $job.chat)
  $list = $win.FindFirst('Descendants', (Cond $AE::NameProperty '消息列表'))
  if (-not $list) { throw '找不到消息列表' }
  $item = Find-Message $list $job.message
  if (-not $item) { throw "消息 $($job.message) 在当前聊天里往上翻了 10 秒也没找到" }
  $card = @(Raw-All $item { param($e) $e.Current.ClassName -eq 'forward-msg' })[[int]$job.nth - 1]
  if (-not $card) { throw "消息 $($job.message) 里找不到第 $($job.nth) 个合并转发" }
  try { $item.GetCurrentPattern([System.Windows.Automation.ScrollItemPattern]::Pattern).ScrollIntoView() } catch {}
  $before = @(Qq-Windows | ForEach-Object { $_.Current.NativeWindowHandle })
  Invoke-Element $card
  $window = Wait-For { Qq-Windows | Where-Object { $before -notcontains $_.Current.NativeWindowHandle -and $_.Current.Name -ne '' } | Select-Object -First 1 } 5000
  if (-not $window) { throw '点开合并转发后没有出现新窗口' }
  $window
}

function Forward-Scroll($window) {
  $root = Wait-For { Raw-First $window { param($e) $e.Current.AutomationId -eq 'ml-root' } } 5000
  if (-not $root) { throw '合并转发窗口里找不到消息列表' }
  $scroll = Raw-First $root { param($e) "$($e.Current.ClassName)" -like 'q-scroll-view*' }
  if (-not $scroll) { throw '合并转发窗口里找不到滚动区域' }
  $loaded = Wait-For { if (Raw-First $scroll { param($e) $e.Current.ClassName -eq 'message' }) { $true } } 8000
  if (-not $loaded) { throw '合并转发窗口里的消息没有加载出来' }
  $scroll
}

function Scroll-Down($scroll) {
  $pattern = try { $scroll.GetCurrentPattern([System.Windows.Automation.ScrollPattern]::Pattern) } catch { $null }
  if (-not $pattern -or -not $pattern.Current.VerticallyScrollable -or $pattern.Current.VerticalScrollPercent -ge 99.9) { return $false }
  $pattern.Scroll('NoAmount', 'LargeIncrement')
  Start-Sleep -Milliseconds 300
  $true
}

function Forward-Walk($e, $msg) {
  $c = $e.Current
  $class = "$($c.ClassName)"
  if ($class -like 'message__timestamp*') { $msg.time = (Raw-Texts $e) -join ' '; return }
  if ($class -like 'user-name*') { $msg.name = (Raw-Texts $e) -join ''; return }
  if ($class -like 'avatar*') {
    if (-not $msg.name) { $msg.name = "$($c.Name)" }
    return
  }
  if ("$($c.AutomationId)" -like 'md-tips__*') { $msg.id = $c.AutomationId.Substring(9); return }
  if ("$($c.AutomationId)" -like 'msg-extra-top-*') {
    if (-not $msg.id) { $msg.id = $c.AutomationId.Substring(14) }
    return
  }
  if ($class -like '*pic-element*') { $msg.parts.Add(@{ type = 'image' }); return }
  if ($class -like '*video-element*') { $msg.parts.Add(@{ type = 'video' }); return }
  if ($class -like 'face-element*') { $msg.parts.Add(@{ type = 'face' }); return }
  if ($class -like 'forward-msg*') { $msg.parts.Add(@{ type = 'forward'; text = ((Raw-Texts $e) -join ' / ') }); return }
  if ($c.ControlType -eq [System.Windows.Automation.ControlType]::Text) {
    if ($c.Name -ne '') { $msg.parts.Add(@{ type = 'text'; text = $c.Name }) }
    return
  }
  $child = $Walker.GetFirstChild($e)
  while ($child -ne $null) {
    Forward-Walk $child $msg
    $child = $Walker.GetNextSibling($child)
  }
}

function Read-Forward($win, $job) {
  $window = Open-Forward $win $job
  try {
    $scroll = Forward-Scroll $window
    $items = New-Object System.Collections.Generic.List[object]
    $seen = @{}
    for ($round = 0; $round -lt 40; $round++) {
      $child = $Walker.GetFirstChild($scroll)
      while ($child -ne $null) {
        if ($child.Current.ClassName -eq 'message') {
          $msg = @{ id = ''; name = ''; time = ''; parts = (New-Object System.Collections.Generic.List[object]) }
          Forward-Walk $child $msg
          $key = if ($msg.id) { $msg.id } else { "$($msg.name)|$($msg.time)|$(($msg.parts | ForEach-Object { "$($_.type):$($_.text)" }) -join '')" }
          if (-not $seen.ContainsKey($key)) {
            $seen[$key] = $true
            $items.Add($msg)
          }
        }
        $child = $Walker.GetNextSibling($child)
      }
      if ($items.Count -ge [int]$job.count -or -not (Scroll-Down $scroll)) { break }
    }
    @{ ok = $true; title = $window.Current.Name; items = $items.ToArray() }
  } finally {
    Close-Window $window
  }
}

function Forward-Pick($scroll, $job) {
  $ordinal = 0
  $child = $Walker.GetFirstChild($scroll)
  while ($child -ne $null) {
    if ($child.Current.ClassName -eq 'message') {
      $pics = @(Raw-All $child { param($e) "$($e.Current.ClassName)" -like '*pic-element*' })
      if ($job.inner) {
        if (Raw-First $child { param($e) $e.Current.AutomationId -eq "md-tips__$($job.inner)" }) { return $pics[[int]$job.image - 1] }
      } elseif ($ordinal + $pics.Count -ge [int]$job.ordinal) {
        return $pics[[int]$job.ordinal - $ordinal - 1]
      }
      $ordinal += $pics.Count
    }
    $child = $Walker.GetNextSibling($child)
  }
  $null
}

function Forward-Image($win, $job) {
  $window = Open-Forward $win $job
  try {
    $scroll = Forward-Scroll $window
    $pic = $null
    for ($round = 0; $round -lt 40; $round++) {
      $pic = Forward-Pick $scroll $job
      if ($pic -or $job.inner -eq '' -or -not (Scroll-Down $scroll)) { break }
    }
    if (-not $pic) { throw "合并转发里找不到第 $($job.ordinal) 张图片" }
    $view = $scroll.Current.BoundingRectangle
    $visible = {
      $r = $pic.Current.BoundingRectangle
      $middle = $r.Top + $r.Height / 2
      if (-not $r.IsEmpty -and $middle -gt $view.Top -and $middle -lt $view.Bottom) { $true }
    }
    if (-not (& $visible)) {
      try { $pic.GetCurrentPattern([System.Windows.Automation.ScrollItemPattern]::Pattern).ScrollIntoView() } catch {}
      if (-not (Wait-For $visible 1500)) { throw "第 $($job.ordinal) 张图片滚动后仍不在可见区域" }
    }
    [void][QqMouse]::SetForegroundWindow([IntPtr]$window.Current.NativeWindowHandle)
    Start-Sleep -Milliseconds 150
    $xy = Center $pic
    [QqMouse]::Click($xy[0], $xy[1], $true)
    $save = Wait-For {
      $window.FindAll('Descendants', (Cond $AE::NameProperty '另存为')) | Where-Object { $_.Current.ClassName -like 'q-context-menu-item*' } | Select-Object -First 1
    } 2000
    if (-not $save) {
      [System.Windows.Forms.SendKeys]::SendWait('{ESC}')
      throw '图片的右键菜单里没有「另存为」'
    }
    Invoke-Element $save
    $dialog = Wait-For { Raw-First $window { param($e) $e.Current.ClassName -eq '#32770' } } 5000
    if (-not $dialog) { throw '点「另存为」后没有出现保存对话框' }
    try {
      $box = Wait-For { Raw-First $dialog { param($e) $e.Current.AutomationId -eq '1001' -and $e.Current.ClassName -eq 'Edit' } } 3000
      if (-not $box) { throw '保存对话框里找不到文件名' }
      $name = $box.Current.Name
    } finally {
      Close-Window $dialog
    }
    @{ ok = $true; md5 = ($name -replace '\.[^.]*$', '') }
  } finally {
    Close-Window $window
  }
}

$Cache = @{}
$Ids = @{}
$NextId = 0
$TreeLimit = 400
$ScanLimit = 20000
$FoundLimit = 50

function Clip($text, $max) {
  $one = "$text" -replace '\s+', ' '
  if ($one.Length -gt $max) { $one.Substring(0, $max) + '…' } else { $one }
}

function Element-Id($e) {
  $runtime = ($e.GetRuntimeId() -join '.')
  if ($Ids.ContainsKey($runtime)) {
    $id = $Ids[$runtime]
  } else {
    if ($Cache.Count -ge 5000) { $Cache.Clear(); $Ids.Clear() }
    $script:NextId++
    $id = "e$($script:NextId)"
    $Ids[$runtime] = $id
  }
  $Cache[$id] = $e
  $id
}

function Describe($e) {
  $c = $e.Current
  $parts = @("[$(Element-Id $e)]", ($c.ControlType.ProgrammaticName -replace '^ControlType\.', ''))
  if ($c.Name) { $parts += '"' + (Clip $c.Name 80) + '"' }
  if ($c.ClassName) { $parts += 'class=' + (Clip $c.ClassName 60) }
  if ($c.AutomationId) { $parts += 'aid=' + (Clip $c.AutomationId 60) }
  $r = $c.BoundingRectangle
  if (-not $r.IsEmpty) { $parts += ('@{0},{1} {2}x{3}' -f [int]$r.X, [int]$r.Y, [int]$r.Width, [int]$r.Height) }
  if ($c.IsOffscreen) { $parts += 'offscreen' }
  if (-not $c.IsEnabled) { $parts += 'disabled' }
  $patterns = @($e.GetSupportedPatterns() | ForEach-Object { $_.ProgrammaticName -replace 'PatternIdentifiers\.Pattern$', '' })
  if ($patterns.Count -gt 0) { $parts += '{' + ($patterns -join ',') + '}' }
  if ($patterns -contains 'Value') {
    $value = $e.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern).Current.Value
    if ($value) { $parts += 'value="' + (Clip $value 80) + '"' }
  }
  $parts -join ' '
}

function Top-Windows {
  $AE::RootElement.FindAll('Children', $All) | Where-Object { $_.Current.Name -ne '' -or $_.Current.ClassName -ne '' }
}

function Target($job) {
  if ($job.element) {
    $e = $Cache[$job.element]
    if (-not $e) { throw "没有元素 $($job.element)：编号来自 ui_tree / ui_find，界面脚本进程重启后全部失效" }
    try { [void]$e.Current.ControlType } catch { throw "元素 $($job.element) 已不在界面上" }
    return $e
  }
  if ($job.window) {
    $win = Top-Windows | Where-Object { $_.Current.Name -like "*$($job.window)*" } | Select-Object -First 1
    if (-not $win) { throw "没有标题含「$($job.window)」的窗口" }
    return $win
  }
  Main-Window
}

function Top-Of($e) {
  $node = $e
  while ($true) {
    $parent = $Walker.GetParent($node)
    if ($parent -eq $null -or $parent -eq $AE::RootElement) { return $node }
    $node = $parent
  }
}

function Activate($processId) {
  try {
    $shell = New-Object -ComObject WScript.Shell
    [void]$shell.AppActivate([int]$processId)
    Start-Sleep -Milliseconds 250
  } catch { }
}

function Bring-Front($e) {
  $top = Top-Of $e
  $handle = $top.Current.NativeWindowHandle
  if ($handle -eq 0) { return }
  $minimized = $false
  try {
    $pattern = $top.GetCurrentPattern([System.Windows.Automation.WindowPattern]::Pattern)
    if ($pattern.Current.WindowVisualState -eq 'Minimized') {
      $pattern.SetWindowVisualState('Normal')
      $minimized = $true
    }
  } catch {}
  if ($minimized -or [QqMouse]::ForegroundProcess() -ne [uint32]$top.Current.ProcessId) {
    [void][QqMouse]::SetForegroundWindow([IntPtr]$handle)
    if ([QqMouse]::ForegroundProcess() -ne [uint32]$top.Current.ProcessId) { [void][QqMouse]::Force([IntPtr]$handle) }
    if ([QqMouse]::ForegroundProcess() -ne [uint32]$top.Current.ProcessId) { Activate $top.Current.ProcessId }
    Start-Sleep -Milliseconds 150
  }
}

function Tree-Walk($e, $level, $depth, $lines) {
  if ($lines.Count -ge $TreeLimit) { return $false }
  $line = ('  ' * $level) + (Describe $e)
  $child = $Walker.GetFirstChild($e)
  if ($level -ge $depth) {
    if ($child -ne $null) { $line += ' …' }
    $lines.Add($line)
    return $true
  }
  $lines.Add($line)
  while ($child -ne $null) {
    if (-not (Tree-Walk $child ($level + 1) $depth $lines)) { return $false }
    $child = $Walker.GetNextSibling($child)
  }
  return $true
}

function Ui-Tree($job) {
  $root = Target $job
  $lines = New-Object System.Collections.Generic.List[string]
  $complete = Tree-Walk $root 0 ([int]$job.depth) $lines
  $text = $lines -join "`n"
  if (-not $complete) { $text += "`n（超过 $TreeLimit 个元素，后面的没有列出；可以从某个子元素开始，或减小 depth）" }
  @{ ok = $true; text = $text }
}

function Like($value, $pattern) { -not $pattern -or "$value" -like "*$pattern*" }

function Ui-Find($job) {
  $root = Target $job
  $found = New-Object System.Collections.Generic.List[string]
  $stack = New-Object System.Collections.Stack
  $stack.Push($root)
  $scanned = 0
  while ($stack.Count -gt 0 -and $found.Count -lt $FoundLimit -and $scanned -lt $ScanLimit) {
    $node = $stack.Pop()
    $scanned++
    $c = $node.Current
    $type = $c.ControlType.ProgrammaticName -replace '^ControlType\.', ''
    if ((Like $c.Name $job.name) -and (Like $c.ClassName $job.class) -and (-not $job.aid -or $c.AutomationId -eq $job.aid) -and (-not $job.type -or $type -eq $job.type) -and $node -ne $root) { $found.Add((Describe $node)) }
    $child = $Walker.GetLastChild($node)
    while ($child -ne $null) {
      $stack.Push($child)
      $child = $Walker.GetPreviousSibling($child)
    }
  }
  $text = if ($found.Count -eq 0) { '没有匹配的元素' } else { $found -join "`n" }
  if ($found.Count -ge $FoundLimit) { $text += "`n（只列出前 $FoundLimit 个）" }
  if ($scanned -ge $ScanLimit) { $text += "`n（扫描了 $ScanLimit 个元素后停止）" }
  @{ ok = $true; text = $text }
}

function Pattern-Of($e, $pattern, $name) {
  try { $e.GetCurrentPattern($pattern) } catch { throw "这个元素不支持 $name" }
}

function Ui-Act($job) {
  $e = Target $job
  switch ($job.action) {
    'invoke' { (Pattern-Of $e ([System.Windows.Automation.InvokePattern]::Pattern) 'Invoke').Invoke() }
    'focus' { $e.SetFocus() }
    'set_value' { (Pattern-Of $e ([System.Windows.Automation.ValuePattern]::Pattern) 'Value').SetValue("$($job.text)") }
    'toggle' { (Pattern-Of $e ([System.Windows.Automation.TogglePattern]::Pattern) 'Toggle').Toggle() }
    'expand' { (Pattern-Of $e ([System.Windows.Automation.ExpandCollapsePattern]::Pattern) 'ExpandCollapse').Expand() }
    'collapse' { (Pattern-Of $e ([System.Windows.Automation.ExpandCollapsePattern]::Pattern) 'ExpandCollapse').Collapse() }
    'select' { (Pattern-Of $e ([System.Windows.Automation.SelectionItemPattern]::Pattern) 'SelectionItem').Select() }
    'scroll_into_view' { (Pattern-Of $e ([System.Windows.Automation.ScrollItemPattern]::Pattern) 'ScrollItem').ScrollIntoView() }
    { $_ -in 'click', 'right_click', 'double_click', 'hover' } {
      $rect = $e.Current.BoundingRectangle
      if ($rect.IsEmpty) { throw '这个元素没有屏幕位置，无法用鼠标操作' }
      Bring-Front $e
      $xy = Center $e
      if ($job.action -eq 'hover') {
        [QqMouse]::Hover($xy[0], $xy[1])
        Start-Sleep -Milliseconds 700
      } else {
        [QqMouse]::Click($xy[0], $xy[1], $job.action -eq 'right_click')
        if ($job.action -eq 'double_click') { [QqMouse]::Click($xy[0], $xy[1], $false) }
      }
    }
    default { throw "未知动作 $($job.action)" }
  }
  Start-Sleep -Milliseconds 300
  $after = try { Describe $e } catch { '（操作后这个元素已不在界面上）' }
  @{ ok = $true; text = $after }
}

function Ui-Keys($job) {
  if ($job.element) {
    $e = Target $job
    Bring-Front $e
    $e.SetFocus()
    Start-Sleep -Milliseconds 100
  }
  if ($job.paste) { Paste-Text "$($job.paste)" }
  if ($job.keys) { [System.Windows.Forms.SendKeys]::SendWait("$($job.keys)") }
  Start-Sleep -Milliseconds 200
  @{ ok = $true; text = '已发送' }
}

function Ui-Shot($job) {
  $e = Target $job
  $r = $e.Current.BoundingRectangle
  if ($r.IsEmpty -or $r.Width -lt 1 -or $r.Height -lt 1) { throw '这个元素没有屏幕位置，无法截图' }
  $bitmap = New-Object System.Drawing.Bitmap ([int]$r.Width), ([int]$r.Height)
  $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
  try {
    $graphics.CopyFromScreen([int]$r.X, [int]$r.Y, 0, 0, $bitmap.Size)
    $bitmap.Save("$($job.path)", [System.Drawing.Imaging.ImageFormat]::Png)
  } finally {
    $graphics.Dispose()
    $bitmap.Dispose()
  }
  @{ ok = $true; text = (Describe $e) }
}

function Process-Name($id) {
  try { [Diagnostics.Process]::GetProcessById([int]$id).ProcessName } catch { '?' }
}

function Ui-Windows {
  $foreground = [QqMouse]::GetForegroundWindow()
  $listed = $false
  $lines = @(foreach ($win in Top-Windows) {
    $line = "$(Describe $win) process=$(Process-Name $win.Current.ProcessId)"
    if ([IntPtr]$win.Current.NativeWindowHandle -eq $foreground) {
      $line += ' foreground'
      $listed = $true
    }
    $line
  })
  if (-not $listed -and $foreground -ne [IntPtr]::Zero) {
    $lines += "前台窗口不在上面：句柄 $foreground，进程 $(Process-Name ([QqMouse]::ForegroundProcess()))，$(if ([QqMouse]::IsWindowVisible($foreground)) { '可见' } else { '不可见' })"
  }
  @{ ok = $true; text = ($lines -join "`n") }
}

Write-Line @{ ready = $true }
while ($null -ne ($line = $Reader.ReadLine())) {
  if ($line.Trim() -eq '') { continue }
  $started = [Diagnostics.Stopwatch]::StartNew()
  $id = $null
  try {
    $job = $line | ConvertFrom-Json
    $id = $job.id
    $result = switch ($job.op) {
      'send' { Send (Main-Window) $job }
      'send_file' { Send-File (Main-Window) $job }
      'voice' { Send-Voice (Main-Window) $job }
      'open' { @{ ok = $true; opened = (Open-Chat (Main-Window) $job.chat) } }
      'current' { @{ ok = $true; chat = (Current-Chat (Main-Window)) } }
      'forward' { Read-Forward (Main-Window) $job }
      'forward_image' { Forward-Image (Main-Window) $job }
      'windows' { Ui-Windows }
      'tree' { Ui-Tree $job }
      'find' { Ui-Find $job }
      'act' { Ui-Act $job }
      'keys' { Ui-Keys $job }
      'shot' { Ui-Shot $job }
      default { throw "未知操作 $($job.op)" }
    }
    if ($result -isnot [System.Collections.IDictionary]) {
      $picked = @(@($result) | Where-Object { $_ -is [System.Collections.IDictionary] }) | Select-Object -Last 1
      if ($null -eq $picked) {
        $shown = "$result"
        throw "界面脚本返回了意外结果（$($result.GetType().FullName)）：$($shown.Substring(0, [Math]::Min(300, $shown.Length)))"
      }
      $result = $picked
    }
    $result.id = $id
    $result.ms = $started.ElapsedMilliseconds
    Write-Line $result
  } catch {
    Write-Line @{ id = $id; ok = $false; error = "$($_.Exception.Message)"; at = "$($_.InvocationInfo.ScriptLineNumber)"; ms = $started.ElapsedMilliseconds }
  }
}
