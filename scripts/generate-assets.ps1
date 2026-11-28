Add-Type -AssemblyName System.Drawing

$publicDir = Join-Path $PSScriptRoot "..\public"
$iconsDir = Join-Path $publicDir "icons"
New-Item -ItemType Directory -Force -Path $iconsDir | Out-Null

function New-RoundedRectPath([float]$x, [float]$y, [float]$w, [float]$h, [float]$r) {
    $path = New-Object System.Drawing.Drawing2D.GraphicsPath
    $d = $r * 2
    if ($r -le 0) {
        $path.AddRectangle((New-Object System.Drawing.RectangleF($x, $y, $w, $h)))
        return $path
    }
    $path.AddArc($x, $y, $d, $d, 180, 90)
    $path.AddArc($x + $w - $d, $y, $d, $d, 270, 90)
    $path.AddArc($x + $w - $d, $y + $h - $d, $d, $d, 0, 90)
    $path.AddArc($x, $y + $h - $d, $d, $d, 90, 90)
    $path.CloseFigure()
    return $path
}

function Draw-EyeEmblem([System.Drawing.Graphics]$g, [float]$cx, [float]$cy, [float]$scale) {
    $w = 320 * $scale
    $h = 176 * $scale
    $left = $cx - $w / 2
    $right = $cx + $w / 2

    $eyePath = New-Object System.Drawing.Drawing2D.GraphicsPath
    $eyePath.AddBezier(
        [float]$left, [float]$cy,
        [float]($cx - $w * 0.28), [float]($cy - $h * 0.82),
        [float]($cx + $w * 0.28), [float]($cy - $h * 0.82),
        [float]$right, [float]$cy
    )
    $eyePath.AddBezier(
        [float]$right, [float]$cy,
        [float]($cx + $w * 0.28), [float]($cy + $h * 0.82),
        [float]($cx - $w * 0.28), [float]($cy + $h * 0.82),
        [float]$left, [float]$cy
    )
    $eyePath.CloseFigure()

    $savedState = $g.Save()
    $g.SetClip($eyePath)

    $bandW = $w / 3.0
    $b1 = New-Object System.Drawing.SolidBrush([System.Drawing.ColorTranslator]::FromHtml("#9CF1F6"))
    $b2 = New-Object System.Drawing.SolidBrush([System.Drawing.ColorTranslator]::FromHtml("#F4FBFB"))
    $b3 = New-Object System.Drawing.SolidBrush([System.Drawing.ColorTranslator]::FromHtml("#D2E4FF"))

    $g.FillRectangle($b1, $left - 4, $cy - $h, $bandW + 5, $h * 2)
    $g.FillRectangle($b2, $left + $bandW, $cy - $h, $bandW + 2, $h * 2)
    $g.FillRectangle($b3, $left + $bandW * 2, $cy - $h, $bandW + 6, $h * 2)

    $b1.Dispose(); $b2.Dispose(); $b3.Dispose()
    $g.Restore($savedState)

    $outlinePen = New-Object System.Drawing.Pen([System.Drawing.Color]::White, [float](18 * $scale))
    $outlinePen.LineJoin = [System.Drawing.Drawing2D.LineJoin]::Round
    $g.DrawPath($outlinePen, $eyePath)
    $outlinePen.Dispose()

    $pupilR = 56 * $scale
    $innerR = 26 * $scale
    $glintR = 10 * $scale

    $darkBrush = New-Object System.Drawing.SolidBrush([System.Drawing.ColorTranslator]::FromHtml("#002022"))
    $tealBrush = New-Object System.Drawing.SolidBrush([System.Drawing.ColorTranslator]::FromHtml("#83D4D8"))
    $whiteBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::White)

    $g.FillEllipse($darkBrush, $cx - $pupilR, $cy - $pupilR, $pupilR * 2, $pupilR * 2)
    $g.FillEllipse($tealBrush, $cx - $innerR, $cy - $innerR, $innerR * 2, $innerR * 2)
    $g.FillEllipse($whiteBrush, $cx + 16 * $scale - $glintR, $cy - 16 * $scale - $glintR, $glintR * 2, $glintR * 2)

    $darkBrush.Dispose(); $tealBrush.Dispose(); $whiteBrush.Dispose()
    $eyePath.Dispose()
}

function Save-AppIcon([string]$filePath, [int]$size, [bool]$maskable) {
    $bmp = New-Object System.Drawing.Bitmap($size, $size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    $g.Clear([System.Drawing.Color]::Transparent)

    $rect = New-Object System.Drawing.RectangleF(0, 0, $size, $size)
    $bgBrush = New-Object System.Drawing.Drawing2D.LinearGradientBrush(
        $rect,
        [System.Drawing.ColorTranslator]::FromHtml("#00696E"),
        [System.Drawing.ColorTranslator]::FromHtml("#0B4F52"),
        45.0
    )

    if ($maskable) {
        $g.FillRectangle($bgBrush, $rect)
        Draw-EyeEmblem $g ($size / 2.0) ($size / 2.0) (($size / 512.0) * 0.78)
    } else {
        $bgPath = New-RoundedRectPath 0 0 $size $size ($size * 0.23)
        $g.FillPath($bgBrush, $bgPath)
        $bgPath.Dispose()
        Draw-EyeEmblem $g ($size / 2.0) ($size / 2.0) ($size / 512.0)
    }

    $bgBrush.Dispose()
    $g.Dispose()
    $bmp.Save($filePath, [System.Drawing.Imaging.ImageFormat]::Png)
    $bmp.Dispose()
}

function Save-OgImage([string]$filePath) {
    $w = 1200
    $h = 630
    $bmp = New-Object System.Drawing.Bitmap($w, $h, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit

    # Background surface gradient
    $bgRect = New-Object System.Drawing.RectangleF(0, 0, $w, $h)
    $bgBrush = New-Object System.Drawing.Drawing2D.LinearGradientBrush(
        $bgRect,
        [System.Drawing.ColorTranslator]::FromHtml("#F4FBFB"),
        [System.Drawing.ColorTranslator]::FromHtml("#E2EAEA"),
        25.0
    )
    $g.FillRectangle($bgBrush, $bgRect)
    $bgBrush.Dispose()

    # Expressive background shapes
    $blob1 = New-Object System.Drawing.SolidBrush([System.Drawing.ColorTranslator]::FromHtml("#CCE8E9"))
    $blob2 = New-Object System.Drawing.SolidBrush([System.Drawing.ColorTranslator]::FromHtml("#9CF1F6"))
    $blob3 = New-Object System.Drawing.SolidBrush([System.Drawing.ColorTranslator]::FromHtml("#D2E4FF"))
    $g.FillEllipse($blob1, 740, -120, 560, 560)
    $g.FillEllipse($blob2, 860, 290, 420, 420)
    $g.FillEllipse($blob3, -120, 420, 340, 340)
    $blob1.Dispose(); $blob2.Dispose(); $blob3.Dispose()

    # Main elevated card
    $cardPath = New-RoundedRectPath 64 56 1072 518 36
    $cardBrush = New-Object System.Drawing.SolidBrush([System.Drawing.ColorTranslator]::FromHtml("#FFFFFF"))
    $cardPen = New-Object System.Drawing.Pen([System.Drawing.ColorTranslator]::FromHtml("#BEC8C8"), 2)
    $g.FillPath($cardBrush, $cardPath)
    $g.DrawPath($cardPen, $cardPath)
    $cardBrush.Dispose(); $cardPen.Dispose(); $cardPath.Dispose()

    # Left icon badge
    $badgePath = New-RoundedRectPath 116 124 148 148 36
    $badgeRect = New-Object System.Drawing.RectangleF(116, 124, 148, 148)
    $badgeBrush = New-Object System.Drawing.Drawing2D.LinearGradientBrush(
        $badgeRect,
        [System.Drawing.ColorTranslator]::FromHtml("#00696E"),
        [System.Drawing.ColorTranslator]::FromHtml("#0B4F52"),
        45.0
    )
    $g.FillPath($badgeBrush, $badgePath)
    Draw-EyeEmblem $g 190 198 0.30
    $badgeBrush.Dispose(); $badgePath.Dispose()

    # Typography
    $titleFont = New-Object System.Drawing.Font("Segoe UI", 46, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
    $subFont = New-Object System.Drawing.Font("Yu Gothic UI", 26, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
    $bodyFont = New-Object System.Drawing.Font("Yu Gothic UI", 21, [System.Drawing.FontStyle]::Regular, [System.Drawing.GraphicsUnit]::Pixel)
    $pillFont = New-Object System.Drawing.Font("Yu Gothic UI", 18, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)

    $onSurface = New-Object System.Drawing.SolidBrush([System.Drawing.ColorTranslator]::FromHtml("#161D1D"))
    $onSurfaceVar = New-Object System.Drawing.SolidBrush([System.Drawing.ColorTranslator]::FromHtml("#3F4948"))
    $primaryBrush = New-Object System.Drawing.SolidBrush([System.Drawing.ColorTranslator]::FromHtml("#00696E"))
    $primaryCont = New-Object System.Drawing.SolidBrush([System.Drawing.ColorTranslator]::FromHtml("#9CF1F6"))
    $onPrimaryCont = New-Object System.Drawing.SolidBrush([System.Drawing.ColorTranslator]::FromHtml("#002022"))
    $secCont = New-Object System.Drawing.SolidBrush([System.Drawing.ColorTranslator]::FromHtml("#CCE8E9"))
    $onSecCont = New-Object System.Drawing.SolidBrush([System.Drawing.ColorTranslator]::FromHtml("#051F20"))

    $g.DrawString("Colorblind views", $titleFont, $onSurface, 296, 126)
    $g.DrawString("色弱の視点をカメラ・画像でリアルタイム体験", $subFont, $primaryBrush, 298, 194)
    $g.DrawString("1型 (P型) ・ 2型 (D型) ・ 3型 (T型) を比較シミュレーション", $bodyFont, $onSurfaceVar, 116, 314)
    $g.DrawString("すべての変換はブラウザ内で完結し、映像や画像は外部送信されません。", $bodyFont, $onSurfaceVar, 116, 354)

    # Feature pills
    $pills = @(
        @{ Text = "完全端末内処理"; X = 116; W = 196; Primary = $true },
        @{ Text = "リアルタイムカメラ"; X = 328; W = 220; Primary = $false },
        @{ Text = "4画面並べて比較"; X = 564; W = 212; Primary = $false },
        @{ Text = "PWA オフライン対応"; X = 792; W = 236; Primary = $false }
    )
    $sf = New-Object System.Drawing.StringFormat
    $sf.Alignment = [System.Drawing.StringAlignment]::Center
    $sf.LineAlignment = [System.Drawing.StringAlignment]::Center

    foreach ($p in $pills) {
        $pPath = New-RoundedRectPath $p.X 436 $p.W 54 27
        if ($p.Primary) {
            $g.FillPath($primaryCont, $pPath)
            $g.DrawString($p.Text, $pillFont, $onPrimaryCont, (New-Object System.Drawing.RectangleF($p.X, 436, $p.W, 54)), $sf)
        } else {
            $g.FillPath($secCont, $pPath)
            $g.DrawString($p.Text, $pillFont, $onSecCont, (New-Object System.Drawing.RectangleF($p.X, 436, $p.W, 54)), $sf)
        }
        $pPath.Dispose()
    }

    $sf.Dispose()
    $titleFont.Dispose(); $subFont.Dispose(); $bodyFont.Dispose(); $pillFont.Dispose()
    $onSurface.Dispose(); $onSurfaceVar.Dispose(); $primaryBrush.Dispose()
    $primaryCont.Dispose(); $onPrimaryCont.Dispose(); $secCont.Dispose(); $onSecCont.Dispose()
    $g.Dispose()

    $bmp.Save($filePath, [System.Drawing.Imaging.ImageFormat]::Png)
    $bmp.Dispose()
}

Save-AppIcon (Join-Path $iconsDir "icon-192.png") 192 $false
Save-AppIcon (Join-Path $iconsDir "icon-512.png") 512 $false
Save-AppIcon (Join-Path $iconsDir "icon-maskable-512.png") 512 $true
Save-AppIcon (Join-Path $iconsDir "apple-touch-icon.png") 180 $false
Save-OgImage (Join-Path $publicDir "og-image.png")

Write-Host "Generated PWA icons and OGP image successfully."
