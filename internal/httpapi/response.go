package httpapi

import (
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"

	"github.com/gsxhnd/ourboros/internal/core"
)

type errorBody struct {
	Error errorDetail `json:"error"`
}

type errorDetail struct {
	Code    string `json:"code"`
	Message string `json:"message"`
	Details any    `json:"details"`
}

func writeJSON(w http.ResponseWriter, status int, value any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	enc := json.NewEncoder(w)
	enc.SetEscapeHTML(false)
	_ = enc.Encode(value)
}

func writeError(w http.ResponseWriter, err error) {
	var coreErr *core.Error
	if errors.As(err, &coreErr) {
		status, code, details := mapCore(coreErr)
		writeAPIError(w, status, code, coreErr.Error(), details)
		return
	}
	// 未包装成 core.Error 的错误（新增代码漏包一层）可能带服务器路径或
	// 内部细节：记进日志，回给浏览器的只有通用文案与可诊断的 code。
	slog.Error("unmapped internal error", "err", err)
	writeAPIError(w, http.StatusInternalServerError, "internal", "internal server error", map[string]any{})
}

func writeAPIError(w http.ResponseWriter, status int, code, message string, details any) {
	if details == nil {
		details = map[string]any{}
	}
	writeJSON(w, status, errorBody{Error: errorDetail{Code: code, Message: message, Details: details}})
}

func mapCore(err *core.Error) (int, string, any) {
	code := err.Code()
	details := map[string]any{}
	if err.Details != nil {
		for key, value := range err.Details {
			details[key] = value
		}
	}
	if err.Kind == core.KindConflict && err.Detail("kind") == "workspace_revision" {
		code = "workspace_conflict"
		details = map[string]any{
			"message":  err.Message,
			"expected": err.Detail("expected"),
			"found":    err.Detail("found"),
		}
	} else if err.Kind == core.KindConflict && !err.OmitConflictMessage {
		details["message"] = err.Message
	}
	switch err.Kind {
	case core.KindInvalidCommand, core.KindForbiddenCommand, core.KindInvalidPath, core.KindInvalidRequest:
		return http.StatusBadRequest, code, details
	case core.KindNotFound:
		return http.StatusNotFound, code, details
	case core.KindUnauthorized:
		return http.StatusUnauthorized, code, details
	case core.KindAlreadyRunning, core.KindConflict:
		return http.StatusConflict, code, details
	case core.KindNotRunning, core.KindReadyTimeout, core.KindBinaryNotFound:
		return http.StatusServiceUnavailable, code, details
	case core.KindTransport:
		return http.StatusBadGateway, code, details
	default:
		return http.StatusInternalServerError, code, details
	}
}

func badRequest(w http.ResponseWriter, message string) {
	writeAPIError(w, http.StatusBadRequest, "invalid_request", message, map[string]any{})
}
