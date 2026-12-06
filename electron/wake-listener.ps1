# -----------------------------------------------------------------------------
# CYPHER offline speech listener (wake word)
#
# Uses Windows' built-in speech recognition (System.Speech dictation) to hear
# what is said, entirely on this PC: no internet, no API quota, and results in
# well under a second. electron/main.js forwards each result to the overlay,
# which checks it for "Hey Cypher" with the same wake-word rules used
# everywhere else. The command that follows is still transcribed by Gemini,
# which is more accurate for free-form speech.
#
# A fixed-phrase grammar was tried first and rejected: in continuous audio it
# reported ordinary sentences ("what time is it") as "hey cypher" with 0.95
# confidence. Dictation + text matching was far more reliable in testing.
#
# Output, one line per utterance:   HEARD <confidence> <text>
# -WaveFile <path>  reads a WAV file instead of the microphone (testing only).
# -----------------------------------------------------------------------------
param(
    [double]$MinConfidence = 0.30,   # below this the text is usually noise
    [string]$WaveFile = ''
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Speech
[Console]::OutputEncoding = [Text.Encoding]::UTF8

function Emit([string]$line) { [Console]::Out.WriteLine($line); [Console]::Out.Flush() }

# Prefer US English, then UK English, then whatever is installed.
$installed = [System.Speech.Recognition.SpeechRecognitionEngine]::InstalledRecognizers()
if ($installed.Count -eq 0) { Emit 'ERROR no-recognizer'; exit 2 }
$info = ($installed | Where-Object { $_.Culture.Name -eq 'en-US' } | Select-Object -First 1)
if (-not $info) { $info = ($installed | Where-Object { $_.Culture.Name -eq 'en-GB' } | Select-Object -First 1) }
if (-not $info) { $info = $installed[0] }

$engine = New-Object System.Speech.Recognition.SpeechRecognitionEngine($info)
$engine.LoadGrammar((New-Object System.Speech.Recognition.DictationGrammar))

try {
    if ($WaveFile) { $engine.SetInputToWaveFile($WaveFile) }
    else { $engine.SetInputToDefaultAudioDevice() }
} catch {
    Emit "ERROR no-microphone $($_.Exception.Message)"
    exit 3
}

Emit "READY $($info.Culture.Name)"

while ($true) {
    try {
        $r = $engine.Recognize([TimeSpan]::FromSeconds(30))
    } catch {
        if ($WaveFile) { Emit 'END'; exit 0 }
        Emit "ERROR recognize $($_.Exception.Message)"
        exit 4
    }
    if ($null -eq $r) {
        if ($WaveFile -and $engine.AudioState -eq 'Stopped') { Emit 'END'; exit 0 }
        continue
    }
    if ($r.Confidence -ge $MinConfidence -and $r.Text) {
        Emit ("HEARD {0:N2} {1}" -f $r.Confidence, $r.Text)
    }
}
