package version

// DevVersion 是未经 -ldflags 注入时的占位值，表示「不是可发布版本」。
const DevVersion = "dev"

// Version 是构建时注入的版本号，例如发布 workflow 里的
// -ldflags "-X github.com/gsxhnd/ourboros/internal/version.Version=0.0.1"。
// 必须是变量而不是常量：常量无法被 -X 覆盖。未经 -ldflags 构建的二进制
// （本地 go run / go build）固定显示 "dev"，避免伪造一个看起来正式但没有
// 对应 tag 的版本号。
var Version = DevVersion

// Display 是给 CLI / API 展示用的版本字符串：正式版本带 v 前缀，本地构建就是 dev。
func Display() string {
	if Version == DevVersion || Version == "" {
		return DevVersion
	}
	if Version[0] == 'v' {
		return Version
	}
	return "v" + Version
}
