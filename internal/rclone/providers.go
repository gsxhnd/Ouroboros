package rclone

import (
	"encoding/json"
	"strconv"
	"strings"
)

// Provider is a rclone backend the UI can render as a form.
type Provider struct {
	Name        string           `json:"name"`
	Description string           `json:"description"`
	Prefix      string           `json:"prefix"`
	Options     []ProviderOption `json:"options"`
}

// ProviderOption is one rclone config field, without any stored secret.
type ProviderOption struct {
	Name      string            `json:"name"`
	Help      string            `json:"help"`
	Type      string            `json:"type"`
	Required  bool              `json:"required"`
	Advanced  bool              `json:"advanced"`
	Password  bool              `json:"password"`
	Sensitive bool              `json:"sensitive"`
	Exclusive bool              `json:"exclusive"`
	Default   string            `json:"default,omitempty"`
	Provider  string            `json:"provider,omitempty"`
	Examples  []ProviderExample `json:"examples,omitempty"`
}

// ProviderExample is a suggested value for an option.
type ProviderExample struct {
	Value    string `json:"value"`
	Help     string `json:"help,omitempty"`
	Provider string `json:"provider,omitempty"`
}

type rawProviders struct {
	Providers []rawProvider `json:"providers"`
}

type rawProvider struct {
	Name        string
	Description string
	Prefix      string
	Hide        bool
	Options     []rawOption
}

type rawOption struct {
	Name       string
	Help       string
	Type       string
	Required   bool
	Advanced   bool
	IsPassword bool
	Sensitive  bool
	Exclusive  bool
	Hide       int
	Provider   string
	DefaultStr string
	Default    any
	Examples   []rawExample
}

type rawExample struct {
	Value    string
	Help     string
	Provider string
}

// ParseProviders keeps the fields the form needs and drops hidden backends,
// hidden options, and any current values rclone might attach.
func ParseProviders(body map[string]any) ([]Provider, error) {
	raw, err := json.Marshal(body)
	if err != nil {
		return nil, err
	}
	var parsed rawProviders
	if err := json.Unmarshal(raw, &parsed); err != nil {
		return nil, err
	}
	out := make([]Provider, 0, len(parsed.Providers))
	for _, provider := range parsed.Providers {
		if provider.Hide || provider.Name == "" {
			continue
		}
		item := Provider{
			Name:        provider.Name,
			Description: provider.Description,
			Prefix:      provider.Prefix,
			Options:     make([]ProviderOption, 0, len(provider.Options)),
		}
		for _, option := range provider.Options {
			// Hidden options are internal state and never rendered; PublicParameters
			// only copies declared visible options, so their values cannot leak.
			if option.Hide != 0 || option.Name == "" {
				continue
			}
			examples := make([]ProviderExample, 0, len(option.Examples))
			for _, example := range option.Examples {
				if example.Value == "" {
					continue
				}
				examples = append(examples, ProviderExample{
					Value:    example.Value,
					Help:     example.Help,
					Provider: example.Provider,
				})
			}
			item.Options = append(item.Options, ProviderOption{
				Name:      option.Name,
				Help:      option.Help,
				Type:      option.Type,
				Required:  option.Required,
				Advanced:  option.Advanced,
				Password:  option.IsPassword,
				Sensitive: option.Sensitive,
				Exclusive: option.Exclusive,
				Default:   defaultString(option),
				Provider:  option.Provider,
				Examples:  examples,
			})
		}
		out = append(out, item)
	}
	return out, nil
}

func defaultString(option rawOption) string {
	if option.DefaultStr != "" {
		return option.DefaultStr
	}
	switch value := option.Default.(type) {
	case string:
		return value
	case bool:
		if value {
			return "true"
		}
	case float64:
		return strconv.FormatFloat(value, 'f', -1, 64)
	}
	return ""
}

// RemoteTypes reads only the backend name from a config/dump body.
func RemoteTypes(body map[string]any) map[string]string {
	out := map[string]string{}
	for name, raw := range body {
		section, ok := raw.(map[string]any)
		if !ok {
			continue
		}
		kind, _ := section["type"].(string)
		if kind != "" {
			out[name] = kind
		}
	}
	return out
}

// PublicParameters copies config/get fields the browser may show.
// Password and sensitive options are dropped. An unknown backend returns nothing.
func PublicParameters(providers []Provider, typeName string, body map[string]any) map[string]any {
	var match *Provider
	for i := range providers {
		if providers[i].Name == typeName {
			match = &providers[i]
			break
		}
	}
	out := map[string]any{}
	if match == nil {
		return out
	}
	// Only copy values for declared, visible, non-credential options. This
	// drops hidden options and any unknown keys in config/get rather than
	// relying on a name blacklist, which missed fields like sas_url and
	// service_account_credentials.
	public := make(map[string]struct{}, len(match.Options))
	for _, option := range match.Options {
		if isCredential(option) {
			continue
		}
		public[strings.ToLower(option.Name)] = struct{}{}
	}
	for key, value := range body {
		if key == "type" {
			continue
		}
		if _, ok := public[strings.ToLower(key)]; !ok {
			continue
		}
		out[key] = value
	}
	return out
}

// publicSensitiveOptions are the sensitive fields that are safe to show: they
// identify the endpoint (host/user/account/path ids) instead of authenticating
// to it. Everything else marked Sensitive is treated as a credential.
var publicSensitiveOptions = map[string]struct{}{
	"host":                   {},
	"user":                   {},
	"username":               {},
	"account":                {},
	"account_id":             {},
	"url":                    {},
	"api_url":                {},
	"domain":                 {},
	"tenant":                 {},
	"client_id":              {},
	"service_principal_name": {},
	"workstation":            {},
	"spn":                    {},
	"msi_object_id":          {},
	"msi_client_id":          {},
	"msi_mi_res_id":          {},
	"namespace":              {},
	"compartment":            {},
	"root_folder_slug":       {},
	"base_folder_uuid":       {},
	"root_folder_id":         {},
	"workspace_id":           {},
	"cloud_name":             {},
	"apple_id":               {},
	"email":                  {},
	"plex_username":          {},
	"root_id":                {},
	"deleted_id":             {},
	"app_id":                 {},
	"team_drive":             {},
	"namenode":               {},
}

// isCredential marks values that must not be sent back to the browser. Hosts,
// usernames and path identifiers are deliberately allowlisted: rclone marks
// them sensitive for logging but they are endpoint metadata, not secrets.
func isCredential(option ProviderOption) bool {
	return isCredentialFields(option.Name, option.Password, option.Sensitive)
}

func isCredentialFields(name string, password, sensitive bool) bool {
	if password {
		return true
	}
	if !sensitive {
		return false
	}
	if _, safe := publicSensitiveOptions[strings.ToLower(name)]; safe {
		return false
	}
	return true
}
