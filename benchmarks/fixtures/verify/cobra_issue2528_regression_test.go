package cobra_test

import (
	"bytes"
	"testing"

	"github.com/spf13/cobra"
)

func TestIssue2528TraverseChildrenStopsAtDoubleDash(t *testing.T) {
	var rootArgs []string
	var childCalled bool
	root := &cobra.Command{
		Use:              "app",
		TraverseChildren: true,
		Args:             cobra.ArbitraryArgs,
		Run: func(_ *cobra.Command, args []string) { rootArgs = args },
	}
	root.AddCommand(&cobra.Command{
		Use: "child",
		Run: func(*cobra.Command, []string) { childCalled = true },
	})
	var out bytes.Buffer
	root.SetOut(&out)
	root.SetErr(&out)
	root.SetArgs([]string{"--", "literal", "child"})
	if err := root.Execute(); err != nil {
		t.Fatalf("execute: %v", err)
	}
	if childCalled {
		t.Fatalf("child handler must not run after --")
	}
	if len(rootArgs) != 2 || rootArgs[0] != "literal" || rootArgs[1] != "child" {
		t.Fatalf("root args = %q, want [literal child]", rootArgs)
	}
}
